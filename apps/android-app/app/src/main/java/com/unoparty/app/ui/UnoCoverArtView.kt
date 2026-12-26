package com.unoparty.app.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.view.View
import kotlin.math.min

/**
 * 纯矢量抗锯齿 Canvas 绘制的 UNO 四色扇形卡牌封面插画组件：
 * - compact = false：用于全屏启动开屏封面（Splash Cover）主视觉
 * - compact = true ：用于首页大厅顶部横幅封面（Hero Banner）插画
 */
class UnoCoverArtView(
    context: Context,
    private val compact: Boolean = false
) : View(context) {

    private data class CardSpec(
        val angleDeg: Float,
        val offsetXFactor: Float,
        val offsetYFactor: Float,
        val fillColor: Int,
        val label: String,
        val isFrontHero: Boolean = false
    )

    private val cards = listOf(
        CardSpec(-24f, -0.22f, 0.04f, Color.parseColor("#2563EB"), "7"),
        CardSpec(-9f, -0.08f, -0.02f, Color.parseColor("#16A34A"), "⇄"),
        CardSpec(7f, 0.07f, -0.02f, Color.parseColor("#EAB308"), "+2"),
        CardSpec(22f, 0.21f, 0.04f, Color.parseColor("#EF4444"), "UNO", isFrontHero = true)
    )

    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#66000000")
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.FILL
    }
    private val cardFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FACC15")
        style = Paint.Style.STROKE
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD_ITALIC)
    }
    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.LEFT
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }

    private val outerRect = RectF()
    private val shadowRect = RectF()
    private val innerRect = RectF()
    private val ovalRect = RectF()

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val cx = w * 0.5f
        val cy = h * 0.52f
        val unit = min(w, h)

        // 1. 背部金色/紫罗兰柔和发光场
        val glowRadius = unit * 0.48f
        glowPaint.shader = RadialGradient(
            cx,
            cy,
            glowRadius,
            intArrayOf(
                Color.parseColor("#55F59E0B"),
                Color.parseColor("#337C3AED"),
                Color.TRANSPARENT
            ),
            floatArrayOf(0f, 0.58f, 1f),
            Shader.TileMode.CLAMP
        )
        canvas.drawCircle(cx, cy, glowRadius, glowPaint)

        // 2. 依次绘制四张扇形展开的立体 UNO 卡牌
        val cardW = unit * (if (compact) 0.40f else 0.37f)
        val cardH = cardW * 1.44f
        val cornerR = cardW * 0.16f
        val borderInset = cardW * 0.085f

        for (spec in cards) {
            canvas.save()
            val cardCx = cx + cardW * spec.offsetXFactor
            val cardCy = cy + cardH * spec.offsetYFactor
            canvas.rotate(spec.angleDeg, cx, cy + cardH * 0.36f)

            val left = cardCx - cardW / 2f
            val top = cardCy - cardH / 2f
            val right = cardCx + cardW / 2f
            val bottom = cardCy + cardH / 2f

            // 投影层
            val shadowOffset = cardW * 0.06f
            shadowRect.set(left + shadowOffset, top + shadowOffset, right + shadowOffset, bottom + shadowOffset)
            canvas.drawRoundRect(shadowRect, cornerR, cornerR, shadowPaint)

            // 白色牌框层
            outerRect.set(left, top, right, bottom)
            canvas.drawRoundRect(outerRect, cornerR, cornerR, borderPaint)

            // 彩色卡芯层
            innerRect.set(
                left + borderInset,
                top + borderInset,
                right - borderInset,
                bottom - borderInset
            )
            cardFillPaint.color = spec.fillColor
            val innerR = cornerR * 0.72f
            canvas.drawRoundRect(innerRect, innerR, innerR, cardFillPaint)

            // 倾斜金色椭圆环
            canvas.save()
            canvas.rotate(-26f, cardCx, cardCy)
            ringPaint.strokeWidth = cardW * 0.075f
            ovalRect.set(
                cardCx - cardW * 0.30f,
                cardCy - cardH * 0.33f,
                cardCx + cardW * 0.30f,
                cardCy + cardH * 0.33f
            )
            canvas.drawOval(ovalRect, ringPaint)
            canvas.restore()

            // 左上角小角标
            if (!compact) {
                cornerPaint.textSize = cardW * 0.20f
                val shortTag = if (spec.isFrontHero) "★" else spec.label
                canvas.drawText(
                    shortTag,
                    innerRect.left + cardW * 0.08f,
                    innerRect.top + cardW * 0.25f,
                    cornerPaint
                )
            }

            // 中央主字标
            textPaint.textSize = if (spec.isFrontHero) cardW * 0.31f else cardW * 0.40f
            textPaint.setShadowLayer(cardW * 0.06f, 0f, cardW * 0.03f, Color.parseColor("#88000000"))
            val textBaseline = cardCy - (textPaint.descent() + textPaint.ascent()) / 2f
            canvas.drawText(spec.label, cardCx, textBaseline, textPaint)

            canvas.restore()
        }
    }
}
