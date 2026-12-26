package com.unoparty.app.net

import java.net.Inet4Address
import java.net.InterfaceAddress
import java.net.NetworkInterface

data class LocalNetworkEndpoint(
    val interfaceName: String,
    val ipv4: String,
    val broadcastIp: String,
    val priority: Int
)

object NetworkUtils {

    /**
     * 遍历底层网卡，自动识别手机自开无网空热点（ap0 / wlan1 / swlan0 / softap0 / rndis0）及常规 Wi-Fi（wlan0）。
     * 解决 Android WifiManager 在手机开启个人热点时返回 0.0.0.0 的底层硬坑。
     */
    fun detectActiveLanEndpoints(): List<LocalNetworkEndpoint> {
        val results = mutableListOf<LocalNetworkEndpoint>()
        val interfaces = try {
            NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
        } catch (_: Exception) {
            emptyList()
        }

        for (nif in interfaces) {
            val usable = try {
                nif.isUp && !nif.isLoopback && !nif.isVirtual
            } catch (_: Exception) {
                false
            }
            if (!usable) continue

            val name = nif.name.lowercase()
            // 排除移动蜂窝数据网卡与 VPN 虚拟隧道
            if (name.startsWith("rmnet") || name.startsWith("ccmni") ||
                name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("dummy")
            ) {
                continue
            }

            val priority = when {
                name.contains("ap") || name.contains("swlan") || name.contains("softap") -> 100
                name.startsWith("wlan") -> 90
                name.startsWith("rndis") || name.startsWith("eth") -> 80
                else -> 50
            }

            for (ia: InterfaceAddress in nif.interfaceAddresses) {
                val addr = ia.address
                if (addr is Inet4Address && !addr.isLoopbackAddress) {
                    val ip = addr.hostAddress ?: continue
                    if (ip.startsWith("169.254.")) continue
                    val bcast = ia.broadcast?.hostAddress ?: computeFallbackBroadcast(ip)
                    results.add(
                        LocalNetworkEndpoint(
                            interfaceName = nif.name,
                            ipv4 = ip,
                            broadcastIp = bcast,
                            priority = priority
                        )
                    )
                }
            }
        }

        return results.sortedByDescending { it.priority }
    }

    fun getPrimaryLanIp(): String {
        return detectActiveLanEndpoints().firstOrNull()?.ipv4 ?: "127.0.0.1"
    }

    fun getBroadcastTargets(): Set<String> {
        val targets = linkedSetOf("255.255.255.255")
        detectActiveLanEndpoints().forEach { targets.add(it.broadcastIp) }
        return targets
    }

    private fun computeFallbackBroadcast(ip: String): String {
        val parts = ip.split(".")
        return if (parts.size == 4) {
            "${parts[0]}.${parts[1]}.${parts[2]}.255"
        } else {
            "255.255.255.255"
        }
    }
}
