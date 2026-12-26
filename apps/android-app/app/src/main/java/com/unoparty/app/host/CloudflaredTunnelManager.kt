package com.unoparty.app.host

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.File

/**
 * 原生 Cloudflare Tunnel 守护进程管理器：
 * 1. 直接执行 nativeLibraryDir 下的 libcloudflared.so（合法绕过 Android 10+ SELinux 私有目录执行限制）。
 * 2. 注入 GODEBUG=netdns=cgo 与 --protocol http2，兼容手机 5G 流量无 /etc/resolv.conf 场景及运营商 UDP 限流。
 */
class CloudflaredTunnelManager(
    private val context: Context,
    private val scope: CoroutineScope,
    private val onPublicUrlReady: (String) -> Unit,
    private val onStatusLog: (String) -> Unit
) {
    private var process: Process? = null
    private var readerJob: Job? = null
    private val urlRegex = Regex("""https://[a-zA-Z0-9-]+\.trycloudflare\.com""")

    @Volatile
    var currentPublicUrl: String? = null
        private set

    /** STOPPED / STARTING / RUNNING / ERROR，与 HostNetworkInfo.tunnelStatus 对齐 */
    @Volatile
    var status: String = "STOPPED"
        private set

    @Volatile
    var lastError: String? = null
        private set

    fun start(localHttpPort: Int) {
        stop()
        val nativeDir = context.applicationInfo.nativeLibraryDir
        val binFile = File(nativeDir, "libcloudflared.so")
        if (!binFile.exists()) {
            status = "ERROR"
            lastError = "未内置 libcloudflared.so（仅局域网/热点直连可用）"
            onStatusLog(lastError ?: "未内置 libcloudflared.so（仅局域网/热点直连可用）")
            return
        }

        status = "STARTING"
        lastError = null
        readerJob = scope.launch(Dispatchers.IO) {
            try {
                onStatusLog("正在建立 Cloudflare 公网加密隧道...")
                val pb = ProcessBuilder(
                    binFile.absolutePath,
                    "tunnel",
                    "--url",
                    "http://127.0.0.1:$localHttpPort",
                    "--no-autoupdate",
                    "--protocol",
                    "http2"
                ).redirectErrorStream(true)

                val env = pb.environment()
                env["GODEBUG"] = "netdns=cgo"
                env["HOME"] = context.filesDir.absolutePath

                val proc = pb.start()
                process = proc

                proc.inputStream.bufferedReader(Charsets.UTF_8).useLines { lines ->
                    for (line in lines) {
                        val match = urlRegex.find(line)
                        if (match != null && currentPublicUrl == null) {
                            currentPublicUrl = match.value
                            status = "RUNNING"
                            lastError = null
                            onStatusLog("公网穿透已就绪: ${match.value}")
                            scope.launch(Dispatchers.Main) {
                                onPublicUrlReady(match.value)
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                status = "ERROR"
                lastError = "公网穿透启动异常: ${e.message}"
                onStatusLog(lastError ?: "公网穿透启动异常")
            }
        }
    }

    fun stop() {
        currentPublicUrl = null
        status = "STOPPED"
        lastError = null
        readerJob?.cancel()
        readerJob = null
        try {
            process?.destroy()
            process?.destroyForcibly()
        } catch (_: Exception) {
        }
        process = null
    }
}
