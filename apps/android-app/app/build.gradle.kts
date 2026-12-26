import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.unoparty.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.unoparty.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 3
        versionName = "0.3.0"

        ndk {
            // 聚焦现代主流 64 位安卓机型，确保 libcloudflared.so 与 QuickJS 原生库 ABI 对齐
            abiFilters += listOf("arm64-v8a")
        }
    }

    signingConfigs {
        create("releaseSigning") {
            val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank() && file(ksPath).exists()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: "unoparty123"
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "unoparty"
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: "unoparty123"
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
            val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            // 若 CI/本地配置了正式签名则使用正式签名，否则回退至 debug 签名，确保打出的 APK 100% 可直接安装上机
            signingConfig = if (!ksPath.isNullOrBlank() && file(ksPath).exists()) {
                signingConfigs.getByName("releaseSigning")
            } else {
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
            // 关键：强制在安装 APK 时将 libcloudflared.so 解压释放到 nativeLibraryDir 并赋予可执行权限（绕过 Android 10+ SELinux 限制）
            useLegacyPackaging = true
        }
        resources {
            excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "/META-INF/INDEX.LIST", "/META-INF/DEPENDENCIES", "/META-INF/LICENSE*", "/META-INF/NOTICE*", "/META-INF/io.netty.versions.properties")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    // Ktor 嵌入式本地 HTTP + WebSocket 网关（CIO 纯协程引擎，无 Netty 平台兼容包袱）
    val ktorVersion = "2.3.12"
    implementation("io.ktor:ktor-server-core:$ktorVersion")
    implementation("io.ktor:ktor-server-cio:$ktorVersion")
    implementation("io.ktor:ktor-server-websockets:$ktorVersion")

    // QuickJS 轻量级同构引擎沙盒（直接运行 TypeScript 编译出的 game-core.quickjs.global.js）
    implementation("app.cash.quickjs:quickjs-android:0.9.2")

    // 离线二维码生成与内置扫码器（零 GMS 依赖，国产无谷歌服务手机完全离线可用）
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
}
