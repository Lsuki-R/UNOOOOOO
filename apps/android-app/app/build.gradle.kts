import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 支持从环境变量（GitHub Actions）或本地 apps/android-app/keystore.properties（已加入 .gitignore）读取固定签名配置
val localSigningProps = Properties().apply {
    val propFile = rootProject.file("keystore.properties")
    if (propFile.isFile) {
        FileInputStream(propFile).use { load(it) }
    }
}

/**
 * 空字符串安全回退：
 * GitHub Actions 中未配置的 Secret 注入环境变量时会变成空字符串 "" 而非 null，
 * 不能仅靠 Kotlin 的 `?:` 判空，必须同时拦截 null 与空白字符串。
 */
fun resolveSigningValue(envKey: String, propKey: String, fallback: String): String {
    val fromEnv = System.getenv(envKey)?.trim()
    if (!fromEnv.isNullOrEmpty()) return fromEnv

    val fromProp = localSigningProps.getProperty(propKey)?.trim()
    if (!fromProp.isNullOrEmpty()) return fromProp

    return fallback
}

val resolvedKeystorePath: String? = System.getenv("ANDROID_KEYSTORE_PATH")
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: localSigningProps.getProperty("storeFile")
        ?.trim()
        ?.takeIf { it.isNotEmpty() }

val resolvedKeystoreFile = resolvedKeystorePath
    ?.let { file(it) }
    ?.takeIf { it.isFile && it.length() > 0L }

val resolvedStorePassword = resolveSigningValue(
    envKey = "ANDROID_KEYSTORE_PASSWORD",
    propKey = "storePassword",
    fallback = "unoparty123"
)
val resolvedKeyAlias = resolveSigningValue(
    envKey = "ANDROID_KEY_ALIAS",
    propKey = "keyAlias",
    fallback = "unoparty"
)
// PKCS12 密钥库中 keyPassword 通常与 storePassword 一致；若漏配 ANDROID_KEY_PASSWORD，优先继承已生效的 storePassword
val resolvedKeyPassword = resolveSigningValue(
    envKey = "ANDROID_KEY_PASSWORD",
    propKey = "keyPassword",
    fallback = resolvedStorePassword
)

android {
    namespace = "com.unoparty.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.unoparty.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 8
        versionName = "1.2.2"

        ndk {
            // 聚焦现代主流 64 位安卓机型，内置 16KB 页对齐版 libcloudflared.so
            abiFilters += listOf("arm64-v8a")
        }
    }

    signingConfigs {
        create("releaseSigning") {
            if (resolvedKeystoreFile != null) {
                storeFile = resolvedKeystoreFile
                storePassword = resolvedStorePassword
                keyAlias = resolvedKeyAlias
                keyPassword = resolvedKeyPassword
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
            signingConfig = if (resolvedKeystoreFile != null) {
                println("✅ [UNO Party Signing] 已启用固定正式签名 (alias=$resolvedKeyAlias)，支持覆盖安装升级。")
                signingConfigs.getByName("releaseSigning")
            } else {
                println("⚠️ [UNO Party Signing] 未检测到固定签名密钥，当前回退至临时 debug 签名。")
                signingConfigs.getByName("debug")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    packaging {
        jniLibs {
            // 强制安装 APK 时将 libcloudflared.so 解压释放到 nativeLibraryDir 并赋予可执行权限（绕过 Android 10+ SELinux 限制）
            useLegacyPackaging = true
        }
        resources {
            excludes += setOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "/META-INF/INDEX.LIST",
                "/META-INF/DEPENDENCIES",
                "/META-INF/LICENSE*",
                "/META-INF/NOTICE*",
                "/META-INF/io.netty.versions.properties"
            )
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    // Ktor 嵌入式本地 HTTP + WebSocket 网关（CIO 纯协程引擎）
    val ktorVersion = "2.3.12"
    implementation("io.ktor:ktor-server-core:$ktorVersion")
    implementation("io.ktor:ktor-server-cio:$ktorVersion")
    implementation("io.ktor:ktor-server-websockets:$ktorVersion")

    // 离线二维码生成与内置扫码器（零 GMS 依赖）
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
}
