package com.unoparty.app.ui

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter

object QrCodeHelper {
    /**
     * 生成可直接注入 WebView `dangerouslySetInnerHTML` 的矢量二维码 SVG，
     * 供 /api/host-info 的 lanEndpoints[].qrSvg / tunnelQrSvg 字段使用。
     */
    fun generateQrSvg(content: String, margin: Int = 1): String? {
        if (content.isBlank()) return null
        return try {
            val hints = mapOf(
                EncodeHintType.CHARACTER_SET to "UTF-8",
                EncodeHintType.MARGIN to margin
            )
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 0, 0, hints)
            val width = matrix.width
            val height = matrix.height
            val path = StringBuilder()
            for (y in 0 until height) {
                for (x in 0 until width) {
                    if (matrix[x, y]) {
                        path.append("M$x ${y}h1v1h-1z")
                    }
                }
            }
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 $width $height\" shape-rendering=\"crispEdges\">" +
                "<rect width=\"100%\" height=\"100%\" fill=\"#ffffff\"/>" +
                "<path d=\"$path\" fill=\"#0f172a\"/>" +
                "</svg>"
        } catch (_: Exception) {
            null
        }
    }

    fun generateQrBitmap(content: String, sizePx: Int = 520): Bitmap? {
        if (content.isBlank()) return null
        return try {
            val hints = mapOf(
                EncodeHintType.CHARACTER_SET to "UTF-8",
                EncodeHintType.MARGIN to 1
            )
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
            val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
            for (x in 0 until sizePx) {
                for (y in 0 until sizePx) {
                    bmp.setPixel(x, y, if (matrix[x, y]) Color.BLACK else Color.WHITE)
                }
            }
            bmp
        } catch (_: Exception) {
            null
        }
    }
}
