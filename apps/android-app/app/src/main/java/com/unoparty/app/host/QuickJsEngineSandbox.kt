package com.unoparty.app.host

import android.content.Context
import app.cash.quickjs.QuickJs
import org.json.JSONObject

/**
 * QuickJS 线程安全权威规则沙盒：
 * 加载 assets/engine/game-core.quickjs.global.js，在手机本地运行与 PC 完全同构的 TypeScript 状态机。
 */
class QuickJsEngineSandbox(private val context: Context) {

    private val lock = Any()
    private var quickJs: QuickJs? = null

    fun initialize(initialModId: String = "classic") {
        synchronized(lock) {
            quickJs?.close()
            val qjs = QuickJs.create()
            val bundleCode = context.assets
                .open("engine/game-core.quickjs.global.js")
                .bufferedReader(Charsets.UTF_8)
                .use { it.readText() }

            qjs.evaluate(bundleCode, "game-core.quickjs.global.js")
            val escapedMod = JSONObject.quote(initialModId)
            qjs.evaluate("globalThis.UnoHostBridge.initRoom($escapedMod);")
            quickJs = qjs
        }
    }

    fun handleClientPayload(payload: JSONObject): JSONObject {
        synchronized(lock) {
            val qjs = quickJs ?: error("QuickJS 引擎尚未初始化")
            val arg = JSONObject.quote(payload.toString())
            val rawResult = qjs.evaluate("globalThis.UnoHostBridge.handleClientPayload($arg);") as? String
                ?: "{\"ok\":false,\"error\":\"Empty QuickJS response\"}"
            return JSONObject(rawResult)
        }
    }

    fun getPlayerViewJson(playerId: String): String {
        synchronized(lock) {
            val qjs = quickJs ?: return "{}"
            val arg = JSONObject.quote(playerId)
            return qjs.evaluate("globalThis.UnoHostBridge.getPlayerViewJson($arg);") as? String ?: "{}"
        }
    }

    fun getRoomSummary(): JSONObject {
        synchronized(lock) {
            val qjs = quickJs ?: return JSONObject()
            val raw = qjs.evaluate("globalThis.UnoHostBridge.getRoomSummaryJson();") as? String ?: "{}"
            return try {
                JSONObject(raw)
            } catch (_: Exception) {
                JSONObject()
            }
        }
    }

    fun isHostToken(token: String?): Boolean {
        if (token.isNullOrBlank()) return false
        synchronized(lock) {
            val qjs = quickJs ?: return false
            val arg = JSONObject.quote(token)
            val res = qjs.evaluate("globalThis.UnoHostBridge.isHostToken($arg);") as? String
            return res == "true"
        }
    }

    fun close() {
        synchronized(lock) {
            try {
                quickJs?.close()
            } catch (_: Exception) {
            }
            quickJs = null
        }
    }
}
