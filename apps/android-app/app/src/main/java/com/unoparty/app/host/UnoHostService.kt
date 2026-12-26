package com.unoparty.app.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.wifi.WifiManager
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.unoparty.app.net.LanRoomBroadcaster
import com.unoparty.app.net.NetworkUtils
import com.unoparty.app.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * 安卓前台保活房主服务 (Foreground Service)：
 * 仅当玩家点击【开始建房】时拉起，持有 CPU WakeLock 与高性能 WifiLock，防止切微信发链接或息屏断连；
 * 点击【关闭房间】时立即销毁所有服务、隧道与唤醒锁，平时零后台驻留耗电。
 */
class UnoHostService : Service() {

    companion object {
        const val CHANNEL_ID = "uno_party_host_channel"
        const val NOTIFICATION_ID = 2026
        const val ACTION_START_HOST = "com.unoparty.app.ACTION_START_HOST"
        const val ACTION_STOP_HOST = "com.unoparty.app.ACTION_STOP_HOST"
        const val EXTRA_ENABLE_TUNNEL = "enable_tunnel"
        const val EXTRA_ROOM_NAME = "room_name"
        const val EXTRA_PORT = "http_port"

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    inner class LocalBinder : Binder() {
        fun getService(): UnoHostService = this@UnoHostService
    }

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    private var sandbox: QuickJsEngineSandbox? = null
    private var server: LocalUnoServer? = null
    private var lanBroadcaster: LanRoomBroadcaster? = null
    private var tunnelManager: CloudflaredTunnelManager? = null

    var currentPort: Int = 8080
        private set
    var roomName: String = "UNO 派对房间"
        private set
    var tunnelEnabled: Boolean = false
        private set
    var latestLog: String = "准备就绪"
        private set

    private val listeners = LinkedHashSet<() -> Unit>()

    val lanJoinUrl: String
        get() = "http://${NetworkUtils.getPrimaryLanIp()}:$currentPort"

    val offlineApkDownloadUrl: String
        get() = "$lanJoinUrl/download"

    val publicJoinUrl: String?
        get() = tunnelManager?.currentPublicUrl

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_HOST -> {
                shutdownHostCompletely()
                return START_NOT_STICKY
            }
            ACTION_START_HOST -> {
                val port = intent.getIntExtra(EXTRA_PORT, 8080)
                val enableTunnel = intent.getBooleanExtra(EXTRA_ENABLE_TUNNEL, false)
                val name = intent.getStringExtra(EXTRA_ROOM_NAME).orEmpty().ifBlank { "UNO 派对房间" }
                if (!isRunning) {
                    bootHostStack(port, name, enableTunnel)
                }
            }
        }
        return START_STICKY
    }

    private fun bootHostStack(port: Int, name: String, enableTunnel: Boolean) {
        currentPort = port
        roomName = name
        tunnelEnabled = enableTunnel
        isRunning = true

        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification("局域网已就绪: $lanJoinUrl"))
        acquireSurvivalLocks()

        val qjs = QuickJsEngineSandbox(applicationContext).also { it.initialize("classic") }
        sandbox = qjs

        val tunnel = CloudflaredTunnelManager(
            context = applicationContext,
            scope = serviceScope,
            onPublicUrlReady = { pubUrl ->
                updateNotification("公网已穿透: $pubUrl")
                notifyStateChanged()
                serviceScope.launch { server?.broadcastHostInfo() }
            },
            onStatusLog = { msg ->
                latestLog = msg
                notifyStateChanged()
                serviceScope.launch { server?.broadcastHostInfo() }
            }
        )
        tunnelManager = tunnel

        val srv = LocalUnoServer(
            context = applicationContext,
            scope = serviceScope,
            port = port,
            engine = qjs,
            publicUrlProvider = { tunnel.currentPublicUrl },
            onRequestShutdownService = {
                serviceScope.launch(Dispatchers.Main) {
                    shutdownHostCompletely()
                }
            },
            tunnelStatusProvider = { tunnel.status },
            tunnelErrorProvider = { tunnel.lastError },
            onStartTunnel = { tunnel.start(port) },
            onStopTunnel = { tunnel.stop() }
        )
        srv.start()
        server = srv

        val broadcaster = LanRoomBroadcaster(
            scope = serviceScope,
            roomId = UUID.randomUUID().toString().take(8),
            httpPort = port,
            bundleHash = srv.localBundleHash,
            statusProvider = {
                val sum = qjs.getRoomSummary()
                Triple(
                    sum.optString("modId", "classic"),
                    sum.optString("phase", "lobby"),
                    sum.optInt("playerCount", 0)
                )
            }
        )
        broadcaster.start { roomName }
        lanBroadcaster = broadcaster

        latestLog = "本地服务已启动 ($lanJoinUrl)"
        if (enableTunnel) {
            tunnel.start(port)
        }
        notifyStateChanged()
    }

    fun shutdownHostCompletely() {
        if (!isRunning) {
            stopSelf()
            return
        }
        isRunning = false
        val srv = server
        serviceScope.launch(Dispatchers.IO) {
            try {
                srv?.broadcastRoomClosedAndDisconnectAll()
            } catch (_: Exception) {
            }
            lanBroadcaster?.stop()
            tunnelManager?.stop()
            srv?.stop()
            sandbox?.close()
            releaseSurvivalLocks()

            launch(Dispatchers.Main) {
                notifyStateChanged()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    fun addStateListener(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun removeStateListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    private fun notifyStateChanged() {
        listeners.toList().forEach { it.invoke() }
    }

    private fun acquireSurvivalLocks() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "UnoParty::HostWakeLock").apply {
                setReferenceCounted(false)
                acquire(6 * 60 * 60 * 1000L) // 最长兜底 6 小时，关房立即释放
            }
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            @Suppress("DEPRECATION")
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(mode, "UnoParty::HostWifiLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseSurvivalLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {
        }
        wakeLock = null
        wifiLock = null
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val chan = NotificationChannel(
                CHANNEL_ID,
                "UNO 房间后台保活服务",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "保持本地 UNO 房间网关与公网穿透在切后台发微信时不断连"
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(chan)
        }
    }

    private fun buildNotification(subtitle: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, UnoHostService::class.java).apply { action = ACTION_STOP_HOST },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("UNO 派对房间运行中")
            .setContentText(subtitle)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "关闭房间", stopIntent)
            .build()
    }

    private fun updateNotification(subtitle: String) {
        val nm = getSystemService(NotificationManager::class.java)
        nm?.notify(NOTIFICATION_ID, buildNotification(subtitle))
    }

    override fun onDestroy() {
        isRunning = false
        lanBroadcaster?.stop()
        tunnelManager?.stop()
        server?.stop()
        sandbox?.close()
        releaseSurvivalLocks()
        serviceScope.cancel()
        super.onDestroy()
    }
}
