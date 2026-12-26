package com.unoparty.app.host

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume

class QuickJsEngineSandbox(private val context: Context) {

    private val mutex = Mutex()
    private var webView: WebView? = null

    @Volatile
    private var cachedSummary: JSONObject = JSONObject()

    @SuppressLint("SetJavaScriptEnabled")
    suspend fun initialize(initialModId: String = "classic") = mutex.withLock {
        val bundleCode = withContext(Dispatchers.IO) {
            context.assets
                .open("engine/game-core.quickjs.global.js")
                .bufferedReader(Charsets.UTF_8)
                .use { it.readText() }
        }

        val wv = withContext(Dispatchers.Main) {
            webView?.let { old ->
                try {
                    old.stopLoading()
                    old.destroy()
                } catch (_: Throwable) {
                }
            }

            val created = WebView(context.applicationContext).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
            }

            withTimeoutOrNull(2500L) {
                suspendCancellableCoroutine<Unit> { cont ->
                    var resumed = false
                    created.webViewClient = object : WebViewClient() {
                        override fun onPageFinished(view: WebView?, url: String?) {
                            if (!resumed && cont.isActive) {
                                resumed = true
                                cont.resume(Unit)
                            }
                        }
                    }
                    created.loadDataWithBaseURL(
                        "https://sandbox.unoparty.local/",
                        "<!DOCTYPE html><html><head><meta charset='utf-8'></head><body></body></html>",
                        "text/html",
                        "UTF-8",
                        null
                    )
                }
            }

            created.onResume()
            created.resumeTimers()
            webView = created
            created
        }

        evalJsUnlocked(wv, bundleCode + "\n;\"READY\";")

        val escapedMod = JSONObject.quote(initialModId)
        val initScript = "(function(){try{" +
            "globalThis.UnoHostBridge.initRoom($escapedMod);" +
            "return String(globalThis.UnoHostBridge.getRoomSummaryJson());" +
            "}catch(e){return '{}';}})();"
        val sumRaw = evalJsUnlocked(wv, initScript)
        cachedSummary = parseJsonSafe(sumRaw)
    }

    suspend fun handleClientPayload(payload: JSONObject): JSONObject = mutex.withLock {
        val wv = webView ?: return@withLock JSONObject()
            .put("ok", false)
            .put("error", "房间规则引擎尚未初始化")

        val arg = JSONObject.quote(payload.toString())
        val script = "(function(){try{" +
            "var r=globalThis.UnoHostBridge.handleClientPayload($arg);" +
            "var s=globalThis.UnoHostBridge.getRoomSummaryJson();" +
            "return JSON.stringify({res:r,sum:s});" +
            "}catch(e){" +
            "return JSON.stringify({res:JSON.stringify({ok:false,error:String(e)}),sum:'{}'});" +
            "}})();"

        val combinedRaw = evalJsUnlocked(wv, script)
        return@withLock try {
            val outer = JSONObject(combinedRaw)
            val sumStr = outer.optString("sum", "{}")
            if (sumStr.isNotBlank() && sumStr != "{}") {
                cachedSummary = parseJsonSafe(sumStr, cachedSummary)
            }
            val defaultErr = JSONObject().put("ok", false).put("error", "Empty engine response").toString()
            val resStr = outer.optString("res", defaultErr)
            parseJsonSafe(resStr, JSONObject().put("ok", false).put("error", "无效引擎响应"))
        } catch (t: Throwable) {
            JSONObject().put("ok", false).put("error", "引擎调用异常: ${t.message}")
        }
    }

    suspend fun getPlayerViewJson(playerId: String): String = mutex.withLock {
        val wv = webView ?: return@withLock "{}"
        val arg = JSONObject.quote(playerId)
        val script = "(function(){try{" +
            "return String(globalThis.UnoHostBridge.getPlayerViewJson($arg));" +
            "}catch(e){return '{}';}})();"
        val raw = evalJsUnlocked(wv, script)
        return@withLock if (raw.isBlank()) "{}" else raw
    }

    fun getRoomSummary(): JSONObject = cachedSummary

    suspend fun isHostToken(token: String?): Boolean {
        if (token.isNullOrBlank()) return false
        return mutex.withLock {
            val wv = webView ?: return@withLock false
            val arg = JSONObject.quote(token)
            val script = "(function(){try{" +
                "return String(globalThis.UnoHostBridge.isHostToken($arg));" +
                "}catch(e){return 'false';}})();"
            evalJsUnlocked(wv, script) == "true"
        }
    }

    fun close() {
        val old = webView
        webView = null
        cachedSummary = JSONObject()
        if (old != null) {
            Handler(Looper.getMainLooper()).post {
                try {
                    old.stopLoading()
                    old.destroy()
                } catch (_: Throwable) {
                }
            }
        }
    }

    private suspend fun evalJsUnlocked(wv: WebView, script: String): String =
        withContext(Dispatchers.Main) {
            suspendCancellableCoroutine { cont ->
                try {
                    wv.evaluateJavascript(script) { raw ->
                        if (!cont.isActive) return@evaluateJavascript
                        cont.resume(decodeEvaluateJsResult(raw))
                    }
                } catch (t: Throwable) {
                    if (cont.isActive) {
                        val errJson = JSONObject()
                            .put("ok", false)
                            .put("error", t.message ?: "evaluateJavascript failed")
                            .toString()
                        cont.resume(errJson)
                    }
                }
            }
        }

    private fun decodeEvaluateJsResult(raw: String?): String {
        if (raw == null || raw == "null" || raw == "undefined") return ""
        if (raw.length >= 2 && raw.first() == '"' && raw.last() == '"') {
            return try {
                JSONArray("[$raw]").optString(0)
            } catch (_: Throwable) {
                raw.substring(1, raw.length - 1)
            }
        }
        return raw
    }

    private fun parseJsonSafe(raw: String, fallback: JSONObject = JSONObject()): JSONObject {
        if (raw.isBlank()) return fallback
        return try {
            JSONObject(raw)
        } catch (_: Throwable) {
            fallback
        }
    }
}
