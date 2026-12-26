package com.unoparty.app.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.unoparty.app.R
import com.unoparty.app.net.LanRoomBroadcaster
import com.unoparty.app.net.NetworkUtils
import com.unoparty.app.ui.MainActivity
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

/**
 * 安卓前台保活房主服务 (Foreground Service)：
 * - 主线程仅完成通知栏注册（显式兼容 Android 14/15/16 dataSync 前台服务类型）
 * - 引擎沙盒、Ktor 网关、UDP 广播与 Cloudflare 隧道全部在后台协程带全局 Throwable 保护异步启动，彻底杜绝建房闪退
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

        @Volatile
        var isBooting: Boolean = false
            private set
    }

    inner class LocalBinder : Binder() {
        fun getService(): UnoHostService = this@UnoHostService
    }

    private val binder = LocalBinder()
    private val coroutineErrorHandler = CoroutineExceptionHandler { _, throwable ->
        latestLog = "后台运行警告: ${throwable.message ?: throwable.javaClass.simpleName}"
        notifyStateChanged()
    }
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main + coroutineErrorHandler)

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    private var sandbox: QuickJsEngineSandbox? = null
    private var server: LocalUnoServer? = null
    private var lanBroadcaster: LanRoomBroadcaster? = null
    private var tunnelManager: CloudflaredTunnelManager? = null

    @Volatile
    var currentPort: Int = 8080
        private set

    @Volatile
    var roomName: String = "UNO 派对房间"
        private set

    @Volatile
    var tunnelEnabled: Boolean = false
        private set

    @Volatile
    var latestLog: String = "准备就绪"
        private set

    @Volatile
    var startupError: String? = null
        private set

    private val listeners = CopyOnWriteArraySet<() -> Unit>()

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
                if (!isRunning && !isBooting) {
                    bootHostStackSafely(port, name, enableTunnel)
                }
            }
        }
        return START_STICKY
    }

    private fun bootHostStackSafely(preferredPort: Int, name: String, enableTunnel: Boolean) {
        currentPort = preferredPort
        roomName = name
        tunnelEnabled = enableTunnel
        startupError = null
        isBooting = true
        isRunning = true
        latestLog = "正在初始化房间引擎与本地网关..."

        try {
            createNotificationChannel()
            val initialNotification = buildNotification("正在启动 UNO 本地房间服务...")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    initialNotification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(NOTIFICATION_ID, initialNotification)
            }
        } catch (t: Throwable) {
            isBooting = false
            isRunning = false
            startupError = "开启前台通知服务被系统拦截: ${t.message}"
            latestLog = startupError ?: "前台服务启动失败"
            notifyStateChanged()
            stopSelf()
            return
        }

        notifyStateChanged()

        serviceScope.launch(Dispatchers.IO) {
            try {
                acquireSurvivalLocks()

                val qjs = QuickJsEngineSandbox(applicationContext)
                qjs.initialize("classic")
                sandbox = qjs

                val tunnel = CloudflaredTunnelManager(
                    context = applicationContext,
                    scope = serviceScope,
                    onPublicUrlReady = { pubUrl ->
                        updateNotification("公网已穿透: $pubUrl")
                        notifyStateChanged()
                        serviceScope.launch(Dispatchers.IO) { server?.broadcastHostInfo() }
                    },
                    onStatusLog = { msg ->
                        latestLog = msg
                        notifyStateChanged()
                        serviceScope.launch(Dispatchers.IO) { server?.broadcastHostInfo() }
                    }
                )
                tunnelManager = tunnel

                val srv = LocalUnoServer(
                    context = applicationContext,
                    scope = serviceScope,
                    port = preferredPort,
                    engine = qjs,
                    publicUrlProvider = { tunnel.currentPublicUrl },
                    onRequestShutdownService = {
                        serviceScope.launch(Dispatchers.Main) {
                            shutdownHostCompletely()
                        }
                    },
                    tunnelStatusProvider = { tunnel.status },
                    tunnelErrorProvider = { tunnel.lastError },
                    onStartTunnel = { tunnel.start(currentPort) },
                    onStopTunnel = { tunnel.stop() }
                )
                val boundPort = srv.start()
                currentPort = boundPort
                server = srv

                val broadcaster = LanRoomBroadcaster(
                    scope = serviceScope,
                    roomId = UUID.randomUUID().toString().take(8),
                    httpPort = boundPort,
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

                isBooting = false
                val readyUrl = lanJoinUrl
                latestLog = "本地房间已就绪 ($readyUrl)"
                updateNotification("局域网已就绪: $readyUrl")
                notifyStateChanged()

                if (enableTunnel) {
                    tunnel.start(boundPort)
                }
            } catch (t: Throwable) {
                isBooting = false
                isRunning = false
                startupError = "建房启动失败 (${t.javaClass.simpleName}): ${t.message}"
                latestLog = startupError ?: "建房启动失败"

                try { lanBroadcaster?.stop() } catch (_: Throwable) {}
                try { tunnelManager?.stop() } catch (_: Throwable) {}
                try { server?.stop() } catch (_: Throwable) {}
                try { sandbox?.close() } catch (_: Throwable) {}
                releaseSurvivalLocks()

                notifyStateChanged()
                launch(Dispatchers.Main) {
                    try {
                        stopForeground(STOP_FOREGROUND_REMOVE)
                    } catch (_: Throwable) {
                    }
                    stopSelf()
                }
            }
        }
    }

    fun shutdownHostCompletely() {
        if (!isRunning && !isBooting) {
            stopSelf()
            return
        }
        isBooting = false
        isRunning = false
        startupError = null
        val srv = server
        serviceScope.launch(Dispatchers.IO) {
            try {
                srv?.broadcastRoomClosedAndDisconnectAll()
            } catch (_: Throwable) {
            }
            try { lanBroadcaster?.stop() } catch (_: Throwable) {}
            try { tunnelManager?.stop() } catch (_: Throwable) {}
            try { srv?.stop() } catch (_: Throwable) {}
            try { sandbox?.close() } catch (_: Throwable) {}
            releaseSurvivalLocks()

            launch(Dispatchers.Main) {
                latestLog = "当前未开服（平时零后台耗电）"
                notifyStateChanged()
                try {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                } catch (_: Throwable) {
                }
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
        for (listener in listeners) {
            try {
                listener.invoke()
            } catch (_: Throwable) {
            }
        }
    }

    private fun acquireSurvivalLocks() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "UnoParty::HostWakeLock").apply {
                setReferenceCounted(false)
                acquire(6 * 60 * 60 * 1000L)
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
        } catch (_: Throwable) {
        }
    }

    private fun releaseSurvivalLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Throwable) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Throwable) {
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
            .setSmallIcon(R.drawable.ic_stat_uno)
            .setContentTitle("UNO 派对房间运行中")
            .setContentText(subtitle)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "关闭房间", stopIntent)
            .build()
    }

    private fun updateNotification(subtitle: String) {
        try {
            val nm = getSystemService(NotificationManager::class.java)
            nm?.notify(NOTIFICATION_ID, buildNotification(subtitle))
        } catch (_: Throwable) {
        }
    }

    override fun onDestroy() {
        isBooting = false
        isRunning = false
        try { lanBroadcaster?.stop() } catch (_: Throwable) {}
        try { tunnelManager?.stop() } catch (_: Throwable) {}
        try { server?.stop() } catch (_: Throwable) {}
        try { sandbox?.close() } catch (_: Throwable) {}
        releaseSurvivalLocks()
        serviceScope.cancel()
        super.onDestroy()
    }
}
