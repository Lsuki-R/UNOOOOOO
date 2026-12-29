package com.unoparty.app.ui

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.unoparty.app.host.UnoHostService
import com.unoparty.app.net.DiscoveredLanRoom
import com.unoparty.app.net.LanRoomScanner
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel

/**
 * 安卓通用 App 首页角色大厅（带全屏开屏封面 + 顶部主题横幅封面 + 建房/进房二合一控制台）。
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val STATE_SPLASH_DISMISSED = "splash_dismissed"
    }

    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var hostService: UnoHostService? = null
    private var bound = false
    private var lanScanner: LanRoomScanner? = null

    private lateinit var hostStatusText: TextView
    private lateinit var publicUrlText: TextView
    private lateinit var qrImageView: ImageView
    private lateinit var qrCaptionText: TextView
    private lateinit var startHostBtn: Button
    private lateinit var enterHostTableBtn: Button
    private lateinit var copyInviteBtn: Button
    private lateinit var toggleApkQrBtn: Button
    private lateinit var stopHostBtn: Button
    private lateinit var tunnelCheckBox: CheckBox
    private lateinit var roomNameInput: EditText
    private lateinit var joinUrlInput: EditText
    private lateinit var lanRoomsContainer: LinearLayout

    private var showingOfflineApkQr = false
    private var splashDismissed = false

    private val hostStateListener: () -> Unit = {
        runOnUiThread { refreshHostPanel() }
    }

    private val serviceConn = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            val b = binder as? UnoHostService.LocalBinder ?: return
            hostService = b.getService().also {
                it.addStateListener(hostStateListener)
            }
            bound = true
            refreshHostPanel()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            hostService?.removeStateListener(hostStateListener)
            hostService = null
            bound = false
            refreshHostPanel()
        }
    }

    private val qrScanLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents?.trim()
        if (!contents.isNullOrBlank()) {
            joinUrlInput.setText(contents)
            openGameTable(normalizeRoomUrl(contents), isLocalHost = false)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        splashDismissed = savedInstanceState?.getBoolean(STATE_SPLASH_DISMISSED, false) ?: false
        requestNotificationPermissionIfNeeded()
        setContentView(buildRootWithCoverOverlay())

        lanScanner = LanRoomScanner(this, uiScope) { rooms ->
            renderDiscoveredRooms(rooms)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean(STATE_SPLASH_DISMISSED, splashDismissed)
        super.onSaveInstanceState(outState)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // 横竖屏无损旋转：保持当前 ScrollView、输入内容与后台开服绑定，不销毁重建亦不重弹启动封面
    }

    override fun onStart() {
        super.onStart()
        bindService(Intent(this, UnoHostService::class.java), serviceConn, Context.BIND_AUTO_CREATE)
        lanScanner?.start()
    }

    override fun onStop() {
        lanScanner?.stop()
        if (bound) {
            hostService?.removeStateListener(hostStateListener)
            unbindService(serviceConn)
            bound = false
        }
        super.onStop()
    }

    override fun onDestroy() {
        uiScope.cancel()
        super.onDestroy()
    }

    private fun buildRootWithCoverOverlay(): View {
        val frame = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
        }

        frame.addView(
            buildLobbyScrollLayout(),
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        // 冷启动且尚未在后台开服时，展示全屏游戏启动封面
        if (!splashDismissed && !UnoHostService.isRunning) {
            val splash = buildSplashCoverOverlay()
            frame.addView(
                splash,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
            splash.postDelayed({ dismissSplashCover(splash) }, 1350L)
        } else {
            splashDismissed = true
        }

        return frame
    }

    private fun buildSplashCoverOverlay(): View {
        val overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            isClickable = true
            isFocusable = true
            background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(
                    Color.parseColor("#060B19"),
                    Color.parseColor("#131C38"),
                    Color.parseColor("#1E1B4B")
                )
            )
            setPadding(dp(28), dp(36), dp(28), dp(36))
        }

        val artView = UnoCoverArtView(this, compact = false).apply {
            layoutParams = LinearLayout.LayoutParams(dp(236), dp(184)).apply {
                bottomMargin = dp(18)
            }
        }
        overlay.addView(artView)

        val mainTitle = TextView(this).apply {
            text = "UNO PARTY"
            textSize = 34f
            gravity = Gravity.CENTER
            letterSpacing = 0.08f
            setTypeface(typeface, Typeface.BOLD_ITALIC)
            setTextColor(Color.parseColor("#F8FAFC"))
        }
        overlay.addView(mainTitle)

        val pillTag = TextView(this).apply {
            text = "经典版 · UNO FLIP! · 毫不留情 · 联名扩展"
            textSize = 11.5f
            gravity = Gravity.CENTER
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#FDE047"))
            background = roundedBg("#26FACC15", "#80FACC15", cornerDp = 99)
            setPadding(dp(16), dp(6), dp(16), dp(6))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(10)
            }
        }
        overlay.addView(pillTag)

        val desc = TextView(this).apply {
            text = "无网热点免扫码直连  ·  Cloudflare 零成本公网穿透"
            textSize = 12.5f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#94A3B8"))
            setPadding(0, dp(16), 0, dp(28))
        }
        overlay.addView(desc)

        val tapHint = TextView(this).apply {
            text = "轻触任意处进入大厅"
            textSize = 11.5f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#64748B"))
        }
        overlay.addView(tapHint)

        overlay.setOnClickListener { dismissSplashCover(overlay) }
        return overlay
    }

    private fun dismissSplashCover(splashView: View) {
        if (splashDismissed || splashView.visibility != View.VISIBLE) return
        splashDismissed = true
        splashView.animate()
            .alpha(0f)
            .setDuration(280L)
            .withEndAction {
                splashView.visibility = View.GONE
            }
            .start()
    }

    private fun buildHeroCoverBanner(): View {
        val banner = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(
                    Color.parseColor("#172554"),
                    Color.parseColor("#1E1B4B"),
                    Color.parseColor("#311042")
                )
            ).apply {
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Color.parseColor("#60A5FA"))
            }
            setPadding(dp(16), dp(14), dp(12), dp(14))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(16)
            }
        }

        val leftCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val appVerName = try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.2.2"
        } catch (_: Exception) {
            "1.2.2"
        }
        val badge = TextView(this).apply {
            text = "UNO PARTY · v$appVerName"
            textSize = 10.5f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#FDE047"))
            background = roundedBg("#26FACC15", "#66FACC15", cornerDp = 99)
            setPadding(dp(10), dp(3), dp(10), dp(3))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(6)
            }
        }
        leftCol.addView(badge)

        val title = TextView(this).apply {
            text = "全规则双模联机派对"
            textSize = 20f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#F8FAFC"))
        }
        leftCol.addView(title)

        val subtitle = TextView(this).apply {
            text = "经典版 · Flip! · 毫不留情 · 联名扩展\n离线热点 & 公网穿透一键开玩"
            textSize = 11.5f
            setLineSpacing(dp(2).toFloat(), 1f)
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(0, dp(4), 0, 0)
        }
        leftCol.addView(subtitle)

        val artThumb = UnoCoverArtView(this, compact = true).apply {
            layoutParams = LinearLayout.LayoutParams(dp(104), dp(84)).apply {
                marginStart = dp(8)
            }
        }

        banner.addView(leftCol)
        banner.addView(artThumb)
        return banner
    }

    private fun buildLobbyScrollLayout(): View {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
            isFillViewport = true
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(22), dp(18), dp(32))
        }

        // 顶部主题视觉封面卡片
        root.addView(buildHeroCoverBanner())

        // ================== 卡片 1：房主一键建房控制台 ==================
        val hostCard = createCardContainer("#111C33", "#3B82F6")
        hostCard.addView(sectionHeader("我是房主：本机一键开服"))

        roomNameInput = createInput("输入房间名称（如：宿舍无情局）").apply {
            setText("UNO 欢乐派对")
        }
        hostCard.addView(roomNameInput)

        tunnelCheckBox = CheckBox(this).apply {
            text = "同时开启 Cloudflare 公网远程穿透（异地微信链接秒进，无外网聚会请取消勾选）"
            isChecked = true
            textSize = 12.5f
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(dp(4), dp(8), dp(4), dp(8))
        }
        hostCard.addView(tunnelCheckBox)

        val batteryGuideBtn = createSecondaryButton("后台防断连：开启「忽略电池优化」").apply {
            setOnClickListener { promptIgnoreBatteryOptimizations() }
        }
        hostCard.addView(batteryGuideBtn)

        startHostBtn = createPrimaryButton("开始建房", "#2563EB").apply {
            setOnClickListener { startLocalHostService() }
        }
        hostCard.addView(startHostBtn)

        hostStatusText = TextView(this).apply {
            text = "当前未开服（平时零后台耗电）"
            textSize = 13f
            setTextColor(Color.parseColor("#E2E8F0"))
            setPadding(0, dp(10), 0, dp(4))
        }
        hostCard.addView(hostStatusText)

        publicUrlText = TextView(this).apply {
            text = ""
            textSize = 12.5f
            setTextColor(Color.parseColor("#38BDF8"))
            visibility = View.GONE
        }
        hostCard.addView(publicUrlText)

        qrImageView = ImageView(this).apply {
            visibility = View.GONE
            adjustViewBounds = true
            setPadding(0, dp(10), 0, dp(4))
        }
        hostCard.addView(qrImageView)

        qrCaptionText = TextView(this).apply {
            textSize = 12f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#94A3B8"))
            visibility = View.GONE
        }
        hostCard.addView(qrCaptionText)

        enterHostTableBtn = createPrimaryButton("进入牌桌（房主上桌）", "#16A34A").apply {
            visibility = View.GONE
            setOnClickListener {
                val port = hostService?.currentPort ?: 8080
                openGameTable("http://127.0.0.1:$port", isLocalHost = true)
            }
        }
        hostCard.addView(enterHostTableBtn)

        copyInviteBtn = createSecondaryButton("一键复制房间邀请链接").apply {
            visibility = View.GONE
            setOnClickListener { copyCurrentInviteUrl() }
        }
        hostCard.addView(copyInviteBtn)

        toggleApkQrBtn = createSecondaryButton("切换「离线热点传 APK 安装包」二维码").apply {
            visibility = View.GONE
            setOnClickListener {
                showingOfflineApkQr = !showingOfflineApkQr
                refreshHostPanel()
            }
        }
        hostCard.addView(toggleApkQrBtn)

        stopHostBtn = createPrimaryButton("关闭房间并停止后台服务", "#DC2626").apply {
            visibility = View.GONE
            setOnClickListener {
                hostService?.shutdownHostCompletely()
                showingOfflineApkQr = false
            }
        }
        hostCard.addView(stopHostBtn)

        root.addView(hostCard)

        // ================== 卡片 2：玩家免扫码搜房 / 口令进房 ==================
        val joinCard = createCardContainer("#131B2E", "#8B5CF6").apply {
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = dp(18)
            layoutParams = lp
        }
        joinCard.addView(sectionHeader("我是玩家：加入附近或远程房间"))

        val lanHint = TextView(this).apply {
            text = "附近局域网 / 手机热点房间（自动扫描中，点击即入）："
            textSize = 12.5f
            setTextColor(Color.parseColor("#94A3B8"))
            setPadding(0, dp(4), 0, dp(8))
        }
        joinCard.addView(lanHint)

        lanRoomsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        renderDiscoveredRooms(emptyList())
        joinCard.addView(lanRoomsContainer)

        joinUrlInput = createInput("粘贴 trycloudflare 公网链接 或 房主IP（如 192.168.43.1:8080）")
        joinCard.addView(joinUrlInput)

        val pasteAndJoinBtn = createPrimaryButton("连接并加入牌桌", "#7C3AED").apply {
            setOnClickListener {
                var raw = joinUrlInput.text?.toString()?.trim().orEmpty()
                if (raw.isBlank()) {
                    raw = readClipboardUrlCandidate()
                    if (raw.isNotBlank()) joinUrlInput.setText(raw)
                }
                if (raw.isBlank()) {
                    Toast.makeText(this@MainActivity, "请先输入或复制房间链接 / IP", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                openGameTable(normalizeRoomUrl(raw), isLocalHost = false)
            }
        }
        joinCard.addView(pasteAndJoinBtn)

        val scanQrBtn = createSecondaryButton("扫一扫房主屏幕二维码进房").apply {
            setOnClickListener {
                val opts = ScanOptions().apply {
                    setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                    setPrompt("对准房主屏幕上的局域网或公网房间二维码")
                    setBeepEnabled(false)
                    setOrientationLocked(false)
                }
                qrScanLauncher.launch(opts)
            }
        }
        joinCard.addView(scanQrBtn)

        root.addView(joinCard)
        scroll.addView(root)
        return scroll
    }

    private fun startLocalHostService() {
        if (UnoHostService.isBooting) return
        val name = roomNameInput.text?.toString()?.trim().orEmpty().ifBlank { "UNO 欢乐派对" }
        val intent = Intent(this, UnoHostService::class.java).apply {
            action = UnoHostService.ACTION_START_HOST
            putExtra(UnoHostService.EXTRA_ROOM_NAME, name)
            putExtra(UnoHostService.EXTRA_ENABLE_TUNNEL, tunnelCheckBox.isChecked)
            putExtra(UnoHostService.EXTRA_PORT, 8080)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent)
            } else {
                startService(intent)
            }
            hostStatusText.setTextColor(Color.parseColor("#38BDF8"))
            hostStatusText.text = "正在启动本地房间引擎，请稍候..."
        } catch (t: Throwable) {
            hostStatusText.setTextColor(Color.parseColor("#FCA5A5"))
            hostStatusText.text = "启动房间服务受阻: ${t.message}"
        }
    }

    private fun refreshHostPanel() {
        val srv = hostService
        val booting = UnoHostService.isBooting
        val active = srv != null && UnoHostService.isRunning && !booting

        startHostBtn.visibility = if (active || booting) View.GONE else View.VISIBLE
        tunnelCheckBox.isEnabled = !active && !booting
        roomNameInput.isEnabled = !active && !booting

        enterHostTableBtn.visibility = if (active) View.VISIBLE else View.GONE
        copyInviteBtn.visibility = if (active) View.VISIBLE else View.GONE
        toggleApkQrBtn.visibility = if (active) View.VISIBLE else View.GONE
        stopHostBtn.visibility = if (active || booting) View.VISIBLE else View.GONE
        qrImageView.visibility = if (active) View.VISIBLE else View.GONE
        qrCaptionText.visibility = if (active) View.VISIBLE else View.GONE

        if (booting) {
            hostStatusText.setTextColor(Color.parseColor("#38BDF8"))
            hostStatusText.text = srv?.latestLog ?: "正在初始化房间引擎与本地网关..."
            publicUrlText.visibility = View.GONE
            return
        }

        if (!active || srv == null) {
            val err = srv?.startupError
            if (!err.isNullOrBlank()) {
                hostStatusText.setTextColor(Color.parseColor("#FCA5A5"))
                hostStatusText.text = err
            } else {
                hostStatusText.setTextColor(Color.parseColor("#E2E8F0"))
                hostStatusText.text = "当前未开服（平时零后台耗电）"
            }
            publicUrlText.visibility = View.GONE
            return
        }

        hostStatusText.setTextColor(Color.parseColor("#E2E8F0"))
        hostStatusText.text = "局域网/热点直连: ${srv.lanJoinUrl}\n状态: ${srv.latestLog}"
        val pub = srv.publicJoinUrl
        if (!pub.isNullOrBlank()) {
            publicUrlText.visibility = View.VISIBLE
            publicUrlText.text = "公网远程链接: $pub"
        } else {
            publicUrlText.visibility = View.GONE
        }

        val targetQrUrl = if (showingOfflineApkQr) {
            srv.offlineApkDownloadUrl
        } else {
            srv.lanJoinUrl
        }
        qrImageView.setImageBitmap(QrCodeHelper.generateQrBitmap(targetQrUrl, 460))
        qrCaptionText.text = if (showingOfflineApkQr) {
            "【离线传包码】同热点安卓朋友用系统浏览器扫码，即可免流量下载安装本 APK\n($targetQrUrl)"
        } else {
            "【免安装进房码】iPhone / 安卓 / 电脑连同一热点或 Wi-Fi 扫码即玩"
        }
        toggleApkQrBtn.text = if (showingOfflineApkQr) {
            "切回「局域网进房」二维码"
        } else {
            "切换「离线热点传 APK 安装包」二维码"
        }
    }

    private fun renderDiscoveredRooms(rooms: List<DiscoveredLanRoom>) {
        lanRoomsContainer.removeAllViews()
        if (rooms.isEmpty()) {
            val emptyView = TextView(this).apply {
                text = "暂未发现附近房间（若热点开启了 AP 隔离，可在下方直接输入房主 IP 如 192.168.43.1:8080）"
                textSize = 12f
                setTextColor(Color.parseColor("#64748B"))
                setPadding(dp(8), dp(8), dp(8), dp(12))
            }
            lanRoomsContainer.addView(emptyView)
            return
        }

        for (room in rooms) {
            val modLabel = when (room.modId) {
                "flip" -> "UNO Flip!"
                "no-mercy" -> "UNO 毫不留情"
                else -> if (room.modId.contains("collab")) "UNO 联名扩展" else "UNO 经典版"
            }
            val btn = Button(this).apply {
                isAllCaps = false
                text = "${room.roomName}  [$modLabel · ${room.playerCount}人]\n${room.httpUrl} (${room.hostPlatform.uppercase()} 房主)"
                setTextColor(Color.WHITE)
                textSize = 13f
                background = roundedBg("#1E293B", "#38BDF8")
                setPadding(dp(12), dp(10), dp(12), dp(10))
                val lp = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                lp.bottomMargin = dp(8)
                layoutParams = lp
                setOnClickListener {
                    openGameTable(room.httpUrl, isLocalHost = false)
                }
            }
            lanRoomsContainer.addView(btn)
        }
    }

    private fun copyCurrentInviteUrl() {
        val srv = hostService ?: return
        val url = srv.publicJoinUrl ?: srv.lanJoinUrl
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("UNO Invite", url))
        Toast.makeText(this, "已复制邀请链接: $url", Toast.LENGTH_SHORT).show()
    }

    private fun readClipboardUrlCandidate(): String {
        return try {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val text = cm.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty().trim()
            val urlMatch = Regex("https?://[^\\s]+").find(text)?.value
            urlMatch ?: if (text.matches(Regex("\\d+\\.\\d+\\.\\d+\\.\\d+(:\\d+)?"))) text else ""
        } catch (_: Throwable) {
            ""
        }
    }

    private fun normalizeRoomUrl(input: String): String {
        val trimmed = input.trim()
        val extracted = Regex("https?://[^\\s]+").find(trimmed)?.value ?: trimmed
        if (extracted.startsWith("http://") || extracted.startsWith("https://")) {
            return extracted.trimEnd('/')
        }
        val withPort = if (extracted.contains(":")) extracted else "$extracted:8080"
        return "http://$withPort"
    }

    private fun openGameTable(roomHttpUrl: String, isLocalHost: Boolean) {
        val intent = Intent(this, GameWebViewActivity::class.java).apply {
            putExtra(GameWebViewActivity.EXTRA_ROOM_URL, roomHttpUrl)
            putExtra(GameWebViewActivity.EXTRA_IS_LOCAL_HOST, isLocalHost)
        }
        startActivity(intent)
    }

    private fun promptIgnoreBatteryOptimizations() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) {
            Toast.makeText(this, "已开启后台无限制保活，切微信发链接不会断连", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Throwable) {
            Toast.makeText(this, "请在系统设置中允许本应用后台无限制运行", Toast.LENGTH_LONG).show()
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    101
                )
            }
        }
    }

    private fun createCardContainer(bgHex: String, borderHex: String): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBg(bgHex, borderHex)
            setPadding(dp(16), dp(16), dp(16), dp(16))
        }
    }

    private fun sectionHeader(title: String): TextView {
        return TextView(this).apply {
            text = title
            textSize = 16.5f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#F1F5F9"))
            setPadding(0, 0, 0, dp(10))
        }
    }

    private fun createInput(hintText: String): EditText {
        return EditText(this).apply {
            hint = hintText
            setHintTextColor(Color.parseColor("#64748B"))
            setTextColor(Color.parseColor("#F8FAFC"))
            textSize = 13.5f
            background = roundedBg("#0F172A", "#334155")
            setPadding(dp(12), dp(10), dp(12), dp(10))
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.bottomMargin = dp(8)
            layoutParams = lp
        }
    }

    private fun createPrimaryButton(label: String, colorHex: String): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 14f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = roundedBg(colorHex, colorHex)
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = dp(8)
            layoutParams = lp
        }
    }

    private fun createSecondaryButton(label: String): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 12.5f
            setTextColor(Color.parseColor("#CBD5E1"))
            background = roundedBg("#1E293B", "#475569")
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = dp(8)
            layoutParams = lp
        }
    }

    private fun roundedBg(fillHex: String, strokeHex: String, cornerDp: Int = 14): GradientDrawable {
        return GradientDrawable().apply {
            cornerRadius = dp(cornerDp).toFloat()
            setColor(Color.parseColor(fillHex))
            setStroke(dp(1), Color.parseColor(strokeHex))
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
