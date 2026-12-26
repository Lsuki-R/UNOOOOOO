package com.unoparty.app.net

import android.content.Context
import android.net.wifi.WifiManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress

const val UNO_LAN_UDP_PORT = 41234
const val UNO_LAN_MAGIC = "UNO_PARTY_V1"

data class DiscoveredLanRoom(
    val roomId: String,
    val roomName: String,
    val hostIp: String,
    val httpPort: Int,
    val hostPlatform: String,
    val modId: String,
    val phase: String,
    val playerCount: Int,
    val bundleHash: String,
    val lastSeenAt: Long
) {
    val httpUrl: String get() = "http://$hostIp:$httpPort"
}

class LanRoomBroadcaster(
    private val scope: CoroutineScope,
    private val roomId: String,
    private val httpPort: Int,
    private val bundleHash: String,
    private val statusProvider: () -> Triple<String, String, Int>
) {
    private var job: Job? = null

    fun start(roomNameProvider: () -> String) {
        stop()
        job = scope.launch(Dispatchers.IO) {
            val socket = try {
                DatagramSocket().apply { broadcast = true }
            } catch (_: Throwable) {
                return@launch
            }
            try {
                while (isActive) {
                    try {
                        val (modId, phase, playerCount) = statusProvider()
                        val json = JSONObject().apply {
                            put("magic", UNO_LAN_MAGIC)
                            put("roomId", roomId)
                            put("roomName", roomNameProvider())
                            put("hostPlatform", "android")
                            put("modId", modId)
                            put("phase", phase)
                            put("playerCount", playerCount)
                            put("httpPort", httpPort)
                            put("wsPath", "/ws")
                            put("bundleHash", bundleHash)
                            put("timestamp", System.currentTimeMillis())
                        }
                        val bytes = json.toString().toByteArray(Charsets.UTF_8)
                        for (bcastIp in NetworkUtils.getBroadcastTargets()) {
                            try {
                                val packet = DatagramPacket(
                                    bytes,
                                    bytes.size,
                                    InetAddress.getByName(bcastIp),
                                    UNO_LAN_UDP_PORT
                                )
                                socket.send(packet)
                            } catch (_: Throwable) {
                            }
                        }
                    } catch (_: Throwable) {
                    }
                    delay(2200)
                }
            } finally {
                try {
                    socket.close()
                } catch (_: Throwable) {
                }
            }
        }
    }

    fun stop() {
        job?.cancel()
        job = null
    }
}

class LanRoomScanner(
    private val context: Context,
    private val scope: CoroutineScope,
    private val onRoomsUpdated: (List<DiscoveredLanRoom>) -> Unit
) {
    private var listenJob: Job? = null
    private var pruneJob: Job? = null
    private var activeSocket: DatagramSocket? = null
    private val rooms = LinkedHashMap<String, DiscoveredLanRoom>()

    fun start() {
        stop()
        val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val multicastLock = wifiManager?.createMulticastLock("uno_party_lan_scan")?.apply {
            setReferenceCounted(false)
            try {
                acquire()
            } catch (_: Throwable) {
            }
        }

        listenJob = scope.launch(Dispatchers.IO) {
            val socket = try {
                DatagramSocket(null).apply {
                    reuseAddress = true
                    bind(InetSocketAddress(UNO_LAN_UDP_PORT))
                }
            } catch (_: Throwable) {
                try {
                    if (multicastLock?.isHeld == true) multicastLock.release()
                } catch (_: Throwable) {
                }
                return@launch
            }
            activeSocket = socket
            val buf = ByteArray(4096)

            try {
                while (isActive) {
                    val packet = DatagramPacket(buf, buf.size)
                    socket.receive(packet)
                    val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
                    val obj = try {
                        JSONObject(text)
                    } catch (_: Throwable) {
                        continue
                    }
                    if (obj.optString("magic") != UNO_LAN_MAGIC) continue

                    val senderIp = packet.address?.hostAddress ?: continue
                    val httpPort = obj.optInt("httpPort", 8080)
                    val roomId = obj.optString("roomId", "$senderIp:$httpPort")
                    val room = DiscoveredLanRoom(
                        roomId = roomId,
                        roomName = obj.optString("roomName", "UNO 房间"),
                        hostIp = senderIp,
                        httpPort = httpPort,
                        hostPlatform = obj.optString("hostPlatform", "android"),
                        modId = obj.optString("modId", "classic"),
                        phase = obj.optString("phase", "lobby"),
                        playerCount = obj.optInt("playerCount", 1),
                        bundleHash = obj.optString("bundleHash", ""),
                        lastSeenAt = System.currentTimeMillis()
                    )
                    synchronized(rooms) {
                        rooms["$senderIp:$httpPort"] = room
                    }
                    publishSnapshot()
                }
            } catch (_: Throwable) {
            } finally {
                try {
                    socket.close()
                } catch (_: Throwable) {
                }
                try {
                    if (multicastLock?.isHeld == true) multicastLock.release()
                } catch (_: Throwable) {
                }
            }
        }

        pruneJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(3000)
                val cutoff = System.currentTimeMillis() - 8000
                var changed = false
                synchronized(rooms) {
                    val iter = rooms.entries.iterator()
                    while (iter.hasNext()) {
                        if (iter.next().value.lastSeenAt < cutoff) {
                            iter.remove()
                            changed = true
                        }
                    }
                }
                if (changed) publishSnapshot()
            }
        }
    }

    private fun publishSnapshot() {
        val list = synchronized(rooms) {
            rooms.values.sortedByDescending { it.lastSeenAt }
        }
        scope.launch(Dispatchers.Main) {
            onRoomsUpdated(list)
        }
    }

    fun stop() {
        listenJob?.cancel()
        pruneJob?.cancel()
        listenJob = null
        pruneJob = null
        try {
            activeSocket?.close()
        } catch (_: Throwable) {
        }
        activeSocket = null
    }
}
