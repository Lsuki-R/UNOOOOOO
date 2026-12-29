package com.unoparty.app.ui

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.unoparty.app.host.UnoHostService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * 全屏沉浸式牌桌容器 + 旧版 APK 增量热加载拦截器 + 房主迷你悬浮球：
 * 1. 进房前自动比对房主端 /api/manifest 的 bundleHash 与本机 assets/manifest.json：
 *    - 版本一致：通过 shouldInterceptRequest 直接从本机 APK 内置 assets/web-client 零延迟秒开静态资源，省去 Cloudflare 穿透静态流量。
 *    - 房主更新了新联名版（本机为旧版 APK）：自动切换为直连拉取房主最新前端与新卡面资源并缓存，免重装 APK 即可同玩！
 * 2. 注入 window.UnoNativeBridge 支持原生振动、跨随机穿透域名的持久化 playerToken/昵称、以及房主局内悬浮窗。
 */
class GameWebViewActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_ROOM_URL = "room_url"
        const val EXTRA_IS_LOCAL_HOST = "is_local_host"
        private const val PREFS_NAME = "uno_party_player_prefs"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var webView: WebView
    private var roomBaseUrl: String = "http://127.0.0.1:8080"
    private var isLocalHostSession: Boolean = false

    @Volatile
    private var useLocalBundledAssets: Boolean = true

    private var hostService: UnoHostService? = null
    private var serviceBound = false
    private var lastBackTapTime = 0L
    private var hostFloatingBtn: TextView? = null

    private val serviceConn = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            hostService = (binder as? UnoHostService.LocalBinder)?.getService()
            serviceBound = true
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            hostService = null
            serviceBound = false
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        enableImmersiveFullscreen()

        roomBaseUrl = intent.getStringExtra(EXTRA_ROOM_URL)?.trimEnd('/') ?: "http://127.0.0.1:8080"
        isLocalHostSession = intent.getBooleanExtra(EXTRA_IS_LOCAL_HOST, false)

        val rootFrame = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            webChromeClient = WebChromeClient()
            webViewClient = createHotLoadAwareWebViewClient()
            addJavascriptInterface(UnoJsBridge(), "UnoNativeBridge")
        }

        rootFrame.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        // 房主本机上桌时，在右上角挂载半透明迷你主机悬浮球（随时查看进房码 / 离线传 APK 码 / 复制公网链接 / 关服）
        if (isLocalHostSession) {
            val floatingBtn = TextView(this).apply {
                text = "房主码/穿透"
                textSize = 11.5f
                setTextColor(Color.WHITE)
                background = GradientDrawable().apply {
                    cornerRadius = dp(20).toFloat()
                    setColor(Color.parseColor("#CC1E293B"))
                    setStroke(dp(1), Color.parseColor("#60A5FA"))
                }
                setPadding(dp(12), dp(7), dp(12), dp(7))
                setOnClickListener { showMiniHostConsoleDialog() }
            }
            val flp = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                gravity = Gravity.TOP or Gravity.END
                topMargin = dp(14)
                marginEnd = dp(14)
            }
            hostFloatingBtn = floatingBtn
            rootFrame.addView(floatingBtn, flp)
        }

        setContentView(rootFrame)
        setupBackMisTouchGuard()

        // 先执行增量热加载清单探测，再进入房间 URL
        scope.launch {
            useLocalBundledAssets = checkCanUseLocalAssets(roomBaseUrl)
            if (!useLocalBundledAssets) {
                Toast.makeText(
                    this@GameWebViewActivity,
                    "检测到房主新版本扩展资源，已自动启用增量热加载",
                    Toast.LENGTH_SHORT
                ).show()
            }
            webView.loadUrl(roomBaseUrl)
        }
    }

    override fun onStart() {
        super.onStart()
        if (isLocalHostSession) {
            bindService(Intent(this, UnoHostService::class.java), serviceConn, Context.BIND_AUTO_CREATE)
        }
    }

    override fun onStop() {
        if (serviceBound) {
            unbindService(serviceConn)
            serviceBound = false
        }
        super.onStop()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        enableImmersiveFullscreen()
        if (::webView.isInitialized) {
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('resize'));",
                    null
                )
            }
        }
    }

    override fun onDestroy() {
        scope.cancel()
        webView.destroy()
        super.onDestroy()
    }

    /**
     * 比对房主 /api/manifest 与本地 assets/manifest.json 的 bundleHash：
     * - 一致 -> true（走本地 APK 内置资源秒开）
     * - 不一致 -> false（走房主端实时热加载最新前端与新联名卡面）
     */
    private suspend fun checkCanUseLocalAssets(baseUrl: String): Boolean = withContext(Dispatchers.IO) {
        if (isLocalHostSession) return@withContext true
        val localHash = try {
            val txt = assets.open("manifest.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
            JSONObject(txt).optString("bundleHash", "")
        } catch (_: Exception) {
            ""
        }
        if (localHash.isBlank()) return@withContext false

        return@withContext try {
            val conn = (URL("$baseUrl/api/manifest").openConnection() as HttpURLConnection).apply {
                connectTimeout = 2500
                readTimeout = 2500
                requestMethod = "GET"
            }
            if (conn.responseCode == 200) {
                val remoteTxt = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                val remoteHash = JSONObject(remoteTxt).optString("bundleHash", "")
                remoteHash.isNotBlank() && remoteHash == localHash
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun createHotLoadAwareWebViewClient(): WebViewClient {
        val roomOriginHost = try {
            Uri.parse(roomBaseUrl).host.orEmpty()
        } catch (_: Exception) {
            ""
        }

        return object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                if (!useLocalBundledAssets || request == null) return null
                if (!request.method.equals("GET", ignoreCase = true)) return null

                val url = request.url ?: return null
                if (!url.host.equals(roomOriginHost, ignoreCase = true)) return null

                val path = url.path.orEmpty()
                // 动态 API、WebSocket 与 APK 下载请求绝不拦截，直接放行给房主网关
                if (path.startsWith("/api/") || path.startsWith("/ws") || path.startsWith("/download")) {
                    return null
                }

                val assetRelPath = path.trim('/').ifEmpty { "index.html" }
                return openLocalWebAssetResponse(assetRelPath)
            }
        }
    }

    private fun openLocalWebAssetResponse(relPath: String): WebResourceResponse? {
        val safePath = relPath.replace("..", "")
        return try {
            val stream = assets.open("web-client/$safePath")
            val mime = when {
                safePath.endsWith(".html", true) -> "text/html"
                safePath.endsWith(".js", true) || safePath.endsWith(".mjs", true) -> "application/javascript"
                safePath.endsWith(".css", true) -> "text/css"
                safePath.endsWith(".svg", true) -> "image/svg+xml"
                safePath.endsWith(".json", true) -> "application/json"
                safePath.endsWith(".png", true) -> "image/png"
                safePath.endsWith(".webp", true) -> "image/webp"
                else -> "application/octet-stream"
            }
            WebResourceResponse(mime, "UTF-8", stream)
        } catch (_: Exception) {
            null
        }
    }

    private fun showMiniHostConsoleDialog() {
        val srv = hostService
        if (srv == null || !UnoHostService.isRunning) {
            Toast.makeText(this, "本地房间服务已停止", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(20), dp(16), dp(20), dp(8))
        }

        val infoText = TextView(this).apply {
            val pub = srv.publicJoinUrl ?: "未开启或连接中"
            text = "局域网/热点地址:\n${srv.lanJoinUrl}\n\n公网远程穿透:\n$pub"
            textSize = 13f
        }
        container.addView(infoText)

        val qrImg = ImageView(this).apply {
            setImageBitmap(QrCodeHelper.generateQrBitmap(srv.lanJoinUrl, 420))
            setPadding(0, dp(10), 0, dp(6))
        }
        container.addView(qrImg)

        val qrTip = TextView(this).apply {
            text = "上方为局域网/热点进房码"
            textSize = 12f
            gravity = Gravity.CENTER
        }
        container.addView(qrTip)

        var isApkMode = false
        val switchQrBtn = Button(this).apply {
            text = "切换为「离线热点传 APK 安装包」二维码"
            isAllCaps = false
            setOnClickListener {
                isApkMode = !isApkMode
                val target = if (isApkMode) srv.offlineApkDownloadUrl else srv.lanJoinUrl
                qrImg.setImageBitmap(QrCodeHelper.generateQrBitmap(target, 420))
                qrTip.text = if (isApkMode) "朋友浏览器扫码免流量下载本 APK" else "上方为局域网/热点进房码"
                text = if (isApkMode) "切回「局域网进房」二维码" else "切换为「离线热点传 APK 安装包」二维码"
            }
        }
        container.addView(switchQrBtn)

        AlertDialog.Builder(this)
            .setTitle("房主迷你控制台")
            .setView(container)
            .setPositiveButton("复制邀请链接") { _, _ ->
                val link = srv.publicJoinUrl ?: srv.lanJoinUrl
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("UNO Invite", link))
                Toast.makeText(this, "已复制: $link", Toast.LENGTH_SHORT).show()
            }
            .setNeutralButton("返回大厅") { _, _ -> finish() }
            .setNegativeButton("继续打牌", null)
            .show()
    }

    /**
     * 防全面屏侧滑误触退房：连按两次返回键才退出牌桌页面（房主后台服务继续保活）。
     */
    private fun setupBackMisTouchGuard() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val now = System.currentTimeMillis()
                if (now - lastBackTapTime < 2000) {
                    finish()
                } else {
                    lastBackTapTime = now
                    Toast.makeText(
                        this@GameWebViewActivity,
                        "再滑一次返回大厅（房主房间仍会在后台保持运行）",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        })
    }

    private fun enableImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    inner class UnoJsBridge {
        private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }

        @JavascriptInterface
        fun vibrate(durationMs: Long) {
            val safeMs = durationMs.coerceIn(10L, 400L)
            try {
                val vib: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib?.vibrate(VibrationEffect.createOneShot(safeMs, VibrationEffect.DEFAULT_AMPLITUDE))
                } else {
                    @Suppress("DEPRECATION")
                    vib?.vibrate(safeMs)
                }
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun getPersistentPlayerToken(): String = prefs.getString("player_token", "").orEmpty()

        @JavascriptInterface
        fun savePersistentPlayerToken(token: String) {
            if (token.isNotBlank()) prefs.edit().putString("player_token", token).apply()
        }

        @JavascriptInterface
        fun getPersistentNickname(): String = prefs.getString("nickname", "").orEmpty()

        @JavascriptInterface
        fun savePersistentNickname(nickname: String) {
            if (nickname.isNotBlank()) prefs.edit().putString("nickname", nickname).apply()
        }

        @JavascriptInterface
        fun copyToClipboard(text: String) {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("UNO", text))
        }

        @JavascriptInterface
        fun shareInviteLink(title: String, url: String) {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, "$title $url")
            }
            startActivity(Intent.createChooser(sendIntent, "分享房间链接"))
        }

        @JavascriptInterface
        fun openHostOverlay() {
            if (isLocalHostSession) {
                runOnUiThread { showMiniHostConsoleDialog() }
            }
        }

        @JavascriptInterface
        fun isAndroidHostMode(): Boolean = isLocalHostSession

        @JavascriptInterface
        fun setHostFloatingVisible(visible: Boolean) {
            runOnUiThread {
                hostFloatingBtn?.visibility = if (visible) View.VISIBLE else View.GONE
            }
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
