package com.unoparty.app.host

import android.content.Context
import com.unoparty.app.net.NetworkUtils
import com.unoparty.app.ui.QrCodeHelper
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.cio.CIO
import io.ktor.server.cio.CIOApplicationEngine
import io.ktor.server.engine.embeddedServer
import io.ktor.server.request.receiveText
import io.ktor.server.response.header
import io.ktor.server.response.respondBytes
import io.ktor.server.response.respondFile
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.pingPeriod
import io.ktor.server.websocket.timeout
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Duration
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/**
 * 安卓本地 Ktor HTTP + WebSocket 权威网关：
 * - 分发内置 web-client 静态资源（供浏览器玩家扫码免安装即玩，以及旧版 APK 增量热加载新联名资源）
 * - 提供 GET /api/manifest、GET /api/host-info、POST /api/host/shutdown
 * - 提供 GET /download（离线裂变传包：直接将本机已安装的 APK 输出供无网热点下的朋友扫码下载安装）
 * - 承载 /ws 权威牌局通道（强制覆写 actorId + 点对点推送 getPlayerView）
 *
 * WebSocket 信封与 apps/pc-host 100% 对齐：
 * 客户端 -> 主机：HELLO / ACTION / HOST_CONTROL / PING
 * 主机 -> 客户端：WELCOME / VIEW_UPDATE / HOST_INFO_UPDATE / ACTION_ERROR / PLAYER_KICKED / ROOM_CLOSED / PONG
 */
class LocalUnoServer(
    private val context: Context,
    private val scope: CoroutineScope,
    private val port: Int,
    private val engine: QuickJsEngineSandbox,
    private val publicUrlProvider: () -> String?,
    private val onRequestShutdownService: () -> Unit,
    private val tunnelStatusProvider: () -> String = { "STOPPED" },
    private val tunnelErrorProvider: () -> String? = { null },
    private val onStartTunnel: () -> Unit = {},
    private val onStopTunnel: () -> Unit = {}
) {
    private var ktorEngine: CIOApplicationEngine? = null
    private val sessionToPlayerId = ConcurrentHashMap<DefaultWebSocketServerSession, String>()
    private val allSessions = Collections.synchronizedSet(LinkedHashSet<DefaultWebSocketServerSession>())
    private val qrSvgCache = ConcurrentHashMap<String, String>()

    val localManifestJson: String by lazy {
        try {
            context.assets.open("manifest.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (_: Exception) {
            JSONObject().apply {
                put("app", "uno-party")
                put("bundleHash", "android-local")
            }.toString()
        }
    }

    val localBundleHash: String by lazy {
        try {
            JSONObject(localManifestJson).optString("bundleHash", "android-local")
        } catch (_: Exception) {
            "android-local"
        }
    }

    fun start() {
        if (ktorEngine != null) return

        val srv = embeddedServer(CIO, port = port, host = "0.0.0.0") {
            install(WebSockets) {
                pingPeriod = Duration.ofSeconds(15)
                timeout = Duration.ofSeconds(45)
                maxFrameSize = 256 * 1024L
            }

            routing {
                // 1. 增量热加载资源指纹清单
                get("/api/manifest") {
                    call.response.header(HttpHeaders.AccessControlAllowOrigin, "*")
                    call.respondText(localManifestJson, ContentType.Application.Json)
                }

                // 2. 房主连接信息接口（与 pc-host HostNetworkInfo 字段完全一致）
                get("/api/host-info") {
                    call.response.header(HttpHeaders.AccessControlAllowOrigin, "*")
                    call.respondText(buildHostInfoJson(), ContentType.Application.Json)
                }

                // 3. 离线热点扫码传包安装接口（直接流式传输当前已安装的 APK 文件）
                get("/download") {
                    val apkFile = File(this@LocalUnoServer.context.applicationInfo.sourceDir)
                    if (!apkFile.exists()) {
                        call.respondText("APK 源文件不存在", status = HttpStatusCode.NotFound)
                        return@get
                    }
                    call.response.header(
                        HttpHeaders.ContentDisposition,
                        "attachment; filename=\"uno-party.apk\""
                    )
                    call.response.header(
                        HttpHeaders.ContentType,
                        "application/vnd.android.package-archive"
                    )
                    call.respondFile(apkFile)
                }

                // 4. 房主网页端一键安全关服接口（兼容 web-client 的 ShutdownRoomButton）
                post("/api/host/shutdown") {
                    val rawBody = try {
                        call.receiveText()
                    } catch (_: Exception) {
                        "{}"
                    }
                    val bodyJson = try {
                        JSONObject(rawBody)
                    } catch (_: Exception) {
                        JSONObject()
                    }
                    val token = bodyJson.optString("playerToken", "")
                        .ifBlank { call.request.headers["x-player-token"].orEmpty() }

                    val summary = engine.getRoomSummary()
                    val isRoomEmpty = summary.optInt("playerCount", 0) == 0

                    if (!isRoomEmpty && !engine.isHostToken(token)) {
                        val err = JSONObject().put("ok", false).put("error", "仅房主可关闭房间与后台服务")
                        call.respondText(err.toString(), ContentType.Application.Json, HttpStatusCode.Forbidden)
                        return@post
                    }

                    val ok = JSONObject().put("ok", true).put("message", "安卓房间服务即将关闭")
                    call.respondText(ok.toString(), ContentType.Application.Json)

                    scope.launch(Dispatchers.IO) {
                        broadcastRoomClosedAndDisconnectAll()
                        onRequestShutdownService()
                    }
                }

                // 5. 权威牌局 WebSocket 通道
                webSocket("/ws") {
                    allSessions.add(this)
                    try {
                        for (frame in incoming) {
                            if (frame !is Frame.Text) continue
                            handleIncomingWsFrame(this, frame.readText())
                        }
                    } catch (_: Exception) {
                    } finally {
                        allSessions.remove(this)
                        val disconnectedPid = sessionToPlayerId.remove(this)
                        if (disconnectedPid != null) {
                            val stillOnline = sessionToPlayerId.containsValue(disconnectedPid)
                            if (!stillOnline) {
                                engine.handleClientPayload(
                                    JSONObject().apply {
                                        put("kind", "PRESENCE")
                                        put("authenticatedPlayerId", disconnectedPid)
                                        put("connected", false)
                                    }
                                )
                                broadcastPlayerViews()
                            }
                        }
                    }
                }

                // 6. 托管 assets/web-client 静态前端资源（支持 SPA fallback 到 index.html）
                get("/{path...}") {
                    val segments = call.parameters.getAll("path").orEmpty()
                    val relPath = segments.joinToString("/").trim('/').ifEmpty { "index.html" }
                    serveAssetOrSpaIndex(call, relPath)
                }
            }
        }

        srv.start(wait = false)
        ktorEngine = srv
    }

    private fun qrSvg(content: String): String =
        qrSvgCache.getOrPut(content) { QrCodeHelper.generateQrSvg(content) ?: "" }

    /**
     * 构造与 packages/game-core protocol.ts HostNetworkInfo 完全一致的 JSON。
     */
    fun buildHostInfoJson(): String {
        val summary = engine.getRoomSummary()
        val publicUrl = publicUrlProvider()?.takeIf { it.isNotBlank() }
        val tunnelStatus = if (publicUrl != null) "RUNNING" else tunnelStatusProvider()
        val tunnelUrl: Any = publicUrl ?: JSONObject.NULL
        val tunnelQrSvg: Any = publicUrl?.let { qrSvg(it) } ?: JSONObject.NULL

        val lanEndpoints = JSONArray()
        val seenUrls = linkedSetOf<String>()
        for (endpoint in NetworkUtils.detectActiveLanEndpoints()) {
            val url = "http://${endpoint.ipv4}:$port"
            if (!seenUrls.add(url)) continue
            lanEndpoints.put(
                JSONObject().apply {
                    put("label", "局域网/热点 · ${endpoint.interfaceName}")
                    put("url", url)
                    put("qrSvg", qrSvg(url))
                }
            )
        }
        if (lanEndpoints.length() == 0) {
            val fallbackUrl = "http://127.0.0.1:$port"
            lanEndpoints.put(
                JSONObject().apply {
                    put("label", "本机回环")
                    put("url", fallbackUrl)
                    put("qrSvg", qrSvg(fallbackUrl))
                }
            )
        }

        val info = JSONObject().apply {
            put("port", port)
            put("roomId", summary.optString("roomId", ""))
            put("modId", summary.optString("modId", "classic"))
            put("modName", summary.optString("modName", "UNO 经典版"))
            put("modVersion", summary.optString("modVersion", "2.0.0"))
            put("requiredAssets", summary.optJSONArray("requiredAssets") ?: JSONArray())
            put("phase", summary.optString("phase", "LOBBY"))
            put("playerCount", summary.optInt("playerCount", 0))
            put("lanEndpoints", lanEndpoints)
            put("ipv6Urls", JSONArray())
            put("tunnelStatus", tunnelStatus)
            put("tunnelUrl", tunnelUrl)
            put("tunnelQrSvg", tunnelQrSvg)
            put("tunnelError", tunnelErrorProvider() ?: JSONObject.NULL)
            put("availableMods", summary.optJSONArray("availableMods") ?: JSONArray())
        }
        return info.toString()
    }

    private suspend fun handleIncomingWsFrame(
        session: DefaultWebSocketServerSession,
        rawText: String
    ) {
        val msg = try {
            JSONObject(rawText)
        } catch (_: Exception) {
            sendActionError(session, "无效的 JSON 消息格式")
            return
        }

        val type = msg.optString("type")
        if (type == "PING") {
            val ts = msg.optLong("ts", 0L)
            session.send(
                Frame.Text(
                    JSONObject().apply {
                        put("type", "PONG")
                        put("ts", ts)
                    }.toString()
                )
            )
            return
        }

        val unwrappedAction = if (type == "ACTION" && msg.optJSONObject("action") != null) {
            msg.getJSONObject("action")
        } else {
            msg
        }
        val actionType = unwrappedAction.optString("type")

        // pc-host 协议：HELLO 握手；同时兼容旧的 JOIN / JOIN_ROOM 顶层信令
        if (type == "HELLO" || type == "JOIN" || actionType == "JOIN_ROOM") {
            val token = msg.optString(
                "playerToken",
                unwrappedAction.optString("playerToken", "")
            ).trim()
            if (token.isBlank()) {
                sendActionError(session, "缺少客户端身份令牌 playerToken")
                return
            }
            val nickname = msg.optString(
                "nickname",
                unwrappedAction.optString("nickname", "玩家")
            ).ifBlank { "玩家" }
            val avatar = msg.optString("avatar", unwrappedAction.optString("avatar", ""))

            val joinRes = engine.handleClientPayload(
                JSONObject().apply {
                    put("kind", "JOIN")
                    put("playerToken", token)
                    put("nickname", nickname)
                    if (avatar.isNotBlank()) put("avatar", avatar)
                }
            )
            if (!joinRes.optBoolean("ok")) {
                sendActionError(session, joinRes.optString("error", "加入房间失败"))
                return
            }

            val pid = joinRes.optString("playerId")
            if (pid.isBlank()) {
                sendActionError(session, "加入房间失败：缺少 playerId")
                return
            }

            // 同一玩家新连接替换旧连接（与 pc-host 行为对齐）
            val replaced = sessionToPlayerId.entries
                .filter { it.value == pid && it.key != session }
                .map { it.key }
            for (old in replaced) {
                sessionToPlayerId.remove(old)
                try {
                    old.close(CloseReason(CloseReason.Codes.NORMAL, "Replaced by newer connection"))
                } catch (_: Exception) {
                }
            }

            sessionToPlayerId[session] = pid
            engine.handleClientPayload(
                JSONObject().apply {
                    put("kind", "PRESENCE")
                    put("authenticatedPlayerId", pid)
                    put("connected", true)
                }
            )

            val welcome = JSONObject().apply {
                put("type", "WELCOME")
                put("playerId", pid)
                put("hostInfo", JSONObject(buildHostInfoJson()))
            }
            session.send(Frame.Text(welcome.toString()))
            broadcastHostInfo()
            broadcastPlayerViews()
            return
        }

        val authedPid = sessionToPlayerId[session]
        if (authedPid.isNullOrBlank()) {
            sendActionError(session, "请先发送 HELLO 完成入座握手")
            return
        }

        if (type == "HOST_CONTROL") {
            val control = msg.optJSONObject("control") ?: JSONObject()
            val command = control.optString("command")
            if (command == "START_TUNNEL" || command == "STOP_TUNNEL") {
                if (engine.getRoomSummary().optString("hostId") != authedPid) {
                    sendActionError(session, "仅房主可执行主机管理指令")
                    return
                }
                if (command == "START_TUNNEL") onStartTunnel() else onStopTunnel()
                broadcastHostInfo()
                return
            }

            val ctrlRes = engine.handleClientPayload(
                JSONObject().apply {
                    put("kind", "HOST_CONTROL")
                    put("authenticatedPlayerId", authedPid)
                    put("control", control)
                }
            )
            if (!ctrlRes.optBoolean("ok")) {
                sendActionError(session, ctrlRes.optString("error", "主机管理指令执行失败"))
                return
            }
            broadcastHostInfo()
            broadcastPlayerViews()
            return
        }

        if (type == "ACTION") {
            val res = engine.handleClientPayload(
                JSONObject().apply {
                    put("kind", "ACTION")
                    put("authenticatedPlayerId", authedPid)
                    put("action", unwrappedAction)
                }
            )
            if (!res.optBoolean("ok")) {
                sendActionError(session, res.optString("error", "操作无效"))
                return
            }

            val kickedId = res.optString("kickedPlayerId", "")
            if (kickedId.isNotBlank()) {
                disconnectKickedSessions(kickedId)
            }
            broadcastHostInfo()
            broadcastPlayerViews()
            return
        }

        sendActionError(session, "未知的消息类型")
    }

    private suspend fun sendActionError(
        session: DefaultWebSocketServerSession,
        message: String
    ) {
        try {
            session.send(
                Frame.Text(
                    JSONObject().apply {
                        put("type", "ACTION_ERROR")
                        put("error", message)
                    }.toString()
                )
            )
        } catch (_: Exception) {
        }
    }

    private suspend fun disconnectKickedSessions(kickedPlayerId: String) {
        val notice = JSONObject().apply {
            put("type", "PLAYER_KICKED")
            put("reason", "你已被房主移出房间")
        }.toString()

        val targets = sessionToPlayerId.entries
            .filter { it.value == kickedPlayerId }
            .map { it.key }

        for (sess in targets) {
            sessionToPlayerId.remove(sess)
            try {
                sess.send(Frame.Text(notice))
                sess.close(CloseReason(CloseReason.Codes.NORMAL, "KICKED_BY_HOST"))
            } catch (_: Exception) {
            }
        }
    }

    suspend fun broadcastHostInfo() {
        val envelope = JSONObject().apply {
            put("type", "HOST_INFO_UPDATE")
            put("hostInfo", JSONObject(buildHostInfoJson()))
        }.toString()
        for (sess in allSessions.toList()) {
            try {
                sess.send(Frame.Text(envelope))
            } catch (_: Exception) {
            }
        }
    }

    private suspend fun broadcastPlayerViews() {
        for ((sess, pid) in sessionToPlayerId.entries.toList()) {
            val viewJson = engine.getPlayerViewJson(pid)
            val envelope = JSONObject().apply {
                put("type", "VIEW_UPDATE")
                put("view", JSONObject(viewJson))
            }.toString()
            try {
                sess.send(Frame.Text(envelope))
            } catch (_: Exception) {
            }
        }
    }

    suspend fun broadcastRoomClosedAndDisconnectAll() {
        val closeMsg = JSONObject().apply {
            put("type", "ROOM_CLOSED")
            put("reason", "房主已关闭房间并退出服务")
        }.toString()

        for (sess in allSessions.toList()) {
            try {
                sess.send(Frame.Text(closeMsg))
                sess.close(CloseReason(CloseReason.Codes.NORMAL, "HOST_SHUTDOWN"))
            } catch (_: Exception) {
            }
        }
        sessionToPlayerId.clear()
        allSessions.clear()
    }

    private suspend fun serveAssetOrSpaIndex(
        call: io.ktor.server.application.ApplicationCall,
        relPath: String
    ) {
        val safePath = relPath.replace("..", "")
        val assetBytes = readWebAssetBytes(safePath) ?: readWebAssetBytes("index.html")
        if (assetBytes == null) {
            call.respondText("web-client 资源尚未同步进 assets", status = HttpStatusCode.NotFound)
            return
        }
        val finalName = if (readWebAssetBytes(safePath) != null) safePath else "index.html"
        call.respondBytes(assetBytes, contentTypeForName(finalName))
    }

    private fun readWebAssetBytes(subPath: String): ByteArray? {
        return try {
            context.assets.open("web-client/$subPath").use { it.readBytes() }
        } catch (_: Exception) {
            null
        }
    }

    private fun contentTypeForName(name: String): ContentType {
        return when {
            name.endsWith(".html", true) -> ContentType.Text.Html
            name.endsWith(".js", true) || name.endsWith(".mjs", true) -> ContentType.Application.JavaScript
            name.endsWith(".css", true) -> ContentType.Text.CSS
            name.endsWith(".json", true) -> ContentType.Application.Json
            name.endsWith(".svg", true) -> ContentType.Image.SVG
            name.endsWith(".png", true) -> ContentType.Image.PNG
            name.endsWith(".webp", true) -> ContentType("image", "webp")
            name.endsWith(".ico", true) -> ContentType("image", "x-icon")
            else -> ContentType.Application.OctetStream
        }
    }

    fun stop() {
        try {
            ktorEngine?.stop(150, 300)
        } catch (_: Exception) {
        }
        ktorEngine = null
    }
}
