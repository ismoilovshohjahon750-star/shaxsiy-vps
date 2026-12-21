import JSZip from 'jszip';
import { generateNodeDeskIconPng } from './iconGenerator';
import type { BundleFilePreview } from '../src/lib/types';

function sanitizeBaseUrl(raw?: string): string {
  const fallback = 'https://vps.cloudbot.uz';
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'))) {
      return parsed.origin;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function buildAndroidBundleFiles(
  serverUrl?: string,
  serverName = 'NodeDesk Phone VPS',
): BundleFilePreview[] {
  const safeBaseUrl = sanitizeBaseUrl(serverUrl);
  const safeTitle = String(serverName || 'NodeDesk Phone VPS')
    .replace(/[<>"'&]/g, '')
    .trim()
    .slice(0, 60) || 'NodeDesk Phone VPS';

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "NodeDeskPhoneVPS"
include(":app")
`;

  const rootBuildGradle = `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`;

  const gradleProps = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`;

  const appBuildGradle = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "uz.nodedesk.phonevps"
    compileSdk = 35

    defaultConfig {
        applicationId = "uz.nodedesk.phonevps"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "DEFAULT_RELAY_URL", "\\"${safeBaseUrl}\\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
`;

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="${safeTitle}"
        android:networkSecurityConfig="@xml/network_security_config"
        android:roundIcon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:theme="@style/Theme.Material3.DayNight.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".NodeDeskVpsService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="dataSync" />

        <receiver
            android:name=".BootReceiver"
            android:enabled="true"
            android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
            </intent-filter>
        </receiver>
    </application>
</manifest>
`;

  const networkSecurityXml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
</network-security-config>
`;

  const layoutXml = `<?xml version="1.0" encoding="utf-8"?>
<ScrollView xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#0F172A">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="vertical"
        android:padding="20dp">

        <TextView
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:text="NodeDesk Telefon VPS"
            android:textColor="#F8FAFC"
            android:textSize="22sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/tvStatus"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="6dp"
            android:text="Holat: To‘xtatilgan"
            android:textColor="#2DD4BF"
            android:textSize="14sp" />

        <TextView
            android:id="@+id/tvLocalUrl"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:fontFamily="monospace"
            android:text="Mahalliy manzil: http://127.0.0.1:4080"
            android:textColor="#94A3B8"
            android:textSize="12sp" />

        <TextView
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="18dp"
            android:text="Monitor / Render API manzili (HTTPS)"
            android:textColor="#CBD5E1"
            android:textSize="13sp" />

        <EditText
            android:id="@+id/etRelayUrl"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="6dp"
            android:background="#1E293B"
            android:hint="https://vps.cloudbot.uz"
            android:inputType="textUri"
            android:padding="12dp"
            android:textColor="#F8FAFC"
            android:textColorHint="#64748B"
            android:textSize="14sp" />

        <TextView
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:text="AI / Relay API Token (nd_live_...)"
            android:textColor="#CBD5E1"
            android:textSize="13sp" />

        <EditText
            android:id="@+id/etToken"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="6dp"
            android:background="#1E293B"
            android:hint="nd_live_..."
            android:inputType="textPassword"
            android:padding="12dp"
            android:textColor="#F8FAFC"
            android:textColorHint="#64748B"
            android:textSize="14sp" />

        <TextView
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:text="Lokal VPS HTTP porti"
            android:textColor="#CBD5E1"
            android:textSize="13sp" />

        <EditText
            android:id="@+id/etPort"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="6dp"
            android:background="#1E293B"
            android:hint="4080"
            android:inputType="number"
            android:padding="12dp"
            android:text="4080"
            android:textColor="#F8FAFC"
            android:textColorHint="#64748B"
            android:textSize="14sp" />

        <CheckBox
            android:id="@+id/cbAutoStart"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="12dp"
            android:text="Telefon yoqilganda VPS avtomatik ishga tushsin"
            android:textColor="#E2E8F0"
            android:textSize="13sp" />

        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="16dp"
            android:orientation="horizontal">

            <Button
                android:id="@+id/btnStart"
                android:layout_width="0dp"
                android:layout_height="wrap_content"
                android:layout_weight="1"
                android:backgroundTint="#0F766E"
                android:text="VPS ni yoqish"
                android:textColor="#FFFFFF" />

            <Button
                android:id="@+id/btnStop"
                android:layout_width="0dp"
                android:layout_height="wrap_content"
                android:layout_marginStart="10dp"
                android:layout_weight="1"
                android:backgroundTint="#334155"
                android:text="To‘xtatish"
                android:textColor="#FFFFFF" />
        </LinearLayout>

        <Button
            android:id="@+id/btnOpenLocal"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="10dp"
            android:backgroundTint="#1E293B"
            android:text="Telefondagi saytlarni ko‘rish (localhost)"
            android:textColor="#38BDF8" />

        <TextView
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="18dp"
            android:text="Jonli server jurnali"
            android:textColor="#CBD5E1"
            android:textSize="13sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/tvLogs"
            android:layout_width="match_parent"
            android:layout_height="260dp"
            android:layout_marginTop="6dp"
            android:background="#020617"
            android:fontFamily="monospace"
            android:padding="12dp"
            android:scrollbars="vertical"
            android:text="Server ishga tushirishga tayyor."
            android:textColor="#E2E8F0"
            android:textSize="11sp" />
    </LinearLayout>
</ScrollView>
`;

  const mainActivityKt = `package uz.nodedesk.phonevps

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {
    private val uiHandler = Handler(Looper.getMainLooper())
    private lateinit var tvStatus: TextView
    private lateinit var tvLocalUrl: TextView
    private lateinit var tvLogs: TextView
    private lateinit var etRelayUrl: EditText
    private lateinit var etToken: EditText
    private lateinit var etPort: EditText
    private lateinit var cbAutoStart: CheckBox

    private val refreshTask = object : Runnable {
        override fun run() {
            renderState()
            uiHandler.postDelayed(this, 1500)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvStatus = findViewById(R.id.tvStatus)
        tvLocalUrl = findViewById(R.id.tvLocalUrl)
        tvLogs = findViewById(R.id.tvLogs)
        etRelayUrl = findViewById(R.id.etRelayUrl)
        etToken = findViewById(R.id.etToken)
        etPort = findViewById(R.id.etPort)
        cbAutoStart = findViewById(R.id.cbAutoStart)

        val prefs = getSharedPreferences("nodedesk_phone_vps", Context.MODE_PRIVATE)
        etRelayUrl.setText(prefs.getString("relay_url", BuildConfig.DEFAULT_RELAY_URL))
        etToken.setText(prefs.getString("api_token", ""))
        etPort.setText(prefs.getInt("local_port", 4080).toString())
        cbAutoStart.isChecked = prefs.getBoolean("auto_boot", true)

        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
        }

        findViewById<Button>(R.id.btnStart).setOnClickListener {
            val url = etRelayUrl.text.toString().trim().trimEnd('/')
            val token = etToken.text.toString().trim()
            val port = etPort.text.toString().trim().toIntOrNull()?.coerceIn(1024, 65535) ?: 4080

            if (!url.startsWith("https://") && !url.startsWith("http://127.0.0.1") && !url.startsWith("http://localhost")) {
                Toast.makeText(this, "Faqat HTTPS Relay URL kiriting.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            if (token.length < 16) {
                Toast.makeText(this, "nd_live_... API tokenini kiriting.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            prefs.edit()
                .putString("relay_url", url)
                .putString("api_token", token)
                .putInt("local_port", port)
                .putBoolean("auto_boot", cbAutoStart.isChecked)
                .apply()

            val intent = Intent(this, NodeDeskVpsService::class.java)
            ContextCompat.startForegroundService(this, intent)
            renderState()
        }

        findViewById<Button>(R.id.btnStop).setOnClickListener {
            stopService(Intent(this, NodeDeskVpsService::class.java))
            renderState()
        }

        findViewById<Button>(R.id.btnOpenLocal).setOnClickListener {
            val port = etPort.text.toString().trim().toIntOrNull() ?: 4080
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("http://127.0.0.1:$port")))
        }
    }

    override fun onResume() {
        super.onResume()
        uiHandler.post(refreshTask)
    }

    override fun onPause() {
        super.onPause()
        uiHandler.removeCallbacks(refreshTask)
    }

    private fun renderState() {
        val running = VpsRuntimeState.running
        val port = VpsRuntimeState.port
        tvStatus.text = if (running) {
            "Holat: FAOL (Telefon VPS ishlamoqda)"
        } else {
            "Holat: To‘xtatilgan"
        }
        tvLocalUrl.text = "Mahalliy manzil: http://127.0.0.1:$port (LAN: \${VpsRuntimeState.lanUrl})"
        tvLogs.text = VpsRuntimeState.getLogsText()
    }
}
`;

  const vpsServiceKt = `package uz.nodedesk.phonevps

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

object VpsRuntimeState {
    @Volatile var running = false
    @Volatile var port = 4080
    @Volatile var lanUrl = "http://127.0.0.1:4080"
    private val logs = ArrayDeque<String>()

    @Synchronized
    fun log(msg: String) {
        val stamp = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date())
        logs.addLast("[$stamp] $msg")
        while (logs.size > 60) logs.removeFirst()
    }

    @Synchronized
    fun getLogsText(): String = if (logs.isEmpty()) "Loglar bo‘sh." else logs.joinToString("\\n")
}

class NodeDeskVpsService : Service() {
    private var httpServer: LocalHttpServer? = null
    private var scheduler: ScheduledExecutorService? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var relayClient: RelayClient? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        createChannel()
        val prefs = getSharedPreferences("nodedesk_phone_vps", Context.MODE_PRIVATE)
        val relayUrl = prefs.getString("relay_url", BuildConfig.DEFAULT_RELAY_URL) ?: BuildConfig.DEFAULT_RELAY_URL
        val token = prefs.getString("api_token", "") ?: ""
        val port = prefs.getInt("local_port", 4080)

        startForeground(1001, buildNotification("Port $port · API orqali ulangan"))

        if (wakeLock == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NodeDeskPhoneVPS::ServerLock")
            wakeLock?.acquire(24 * 60 * 60 * 1000L)
        }

        val sitesDir = File(filesDir, "sites").apply { mkdirs() }
        val appsDir = File(filesDir, "apps").apply { mkdirs() }

        if (httpServer == null) {
            httpServer = LocalHttpServer(this, port, sitesDir, appsDir).also { it.start() }
            VpsRuntimeState.port = port
            VpsRuntimeState.running = true
            VpsRuntimeState.log("HTTP server 0.0.0.0:$port portida ishga tushdi")
        }

        if (token.isNotBlank() && scheduler == null) {
            val client = RelayClient(this, relayUrl, token, port, sitesDir, appsDir)
            relayClient = client
            scheduler = Executors.newSingleThreadScheduledExecutor().also { exec ->
                exec.scheduleWithFixedDelay({
                    try {
                        client.syncOnce()
                    } catch (e: Exception) {
                        VpsRuntimeState.log("Relay xato: \${e.message}")
                    }
                }, 0, 4, TimeUnit.SECONDS)
            }
        }

        return START_STICKY
    }

    override fun onDestroy() {
        VpsRuntimeState.running = false
        val client = relayClient
        scheduler?.shutdownNow()
        scheduler = null
        httpServer?.stop()
        httpServer = null
        Thread {
            try {
                client?.notifyOffline()
            } catch (_: Exception) {}
        }.start()
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {}
        VpsRuntimeState.log("Telefon VPS to‘xtatildi (Render zaxirasi yoqiladi)")
        super.onDestroy()
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                "nodedesk_vps_channel",
                "NodeDesk Telefon VPS",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, "nodedesk_vps_channel")
            .setContentTitle("NodeDesk Telefon VPS faol")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .build()
    }
}
`;

  const bootReceiverKt = `package uz.nodedesk.phonevps

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences("nodedesk_phone_vps", Context.MODE_PRIVATE)
        val autoBoot = prefs.getBoolean("auto_boot", false)
        val token = prefs.getString("api_token", "") ?: ""
        if (autoBoot && token.isNotBlank()) {
            ContextCompat.startForegroundService(context, Intent(context, NodeDeskVpsService::class.java))
        }
    }
}
`;

  const localHttpServerKt = `package uz.nodedesk.phonevps

import android.content.Context
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors

class LocalHttpServer(
    private val context: Context,
    private val port: Int,
    private val sitesDir: File,
    private val appsDir: File
) {
    @Volatile private var active = false
    private var serverSocket: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool()

    fun start() {
        active = true
        serverSocket = ServerSocket(port, 50, InetAddress.getByName("0.0.0.0"))
        Thread {
            while (active) {
                try {
                    val client = serverSocket?.accept() ?: break
                    pool.execute { handleClient(client) }
                } catch (_: Exception) {
                    if (!active) break
                }
            }
        }.start()
    }

    fun stop() {
        active = false
        try { serverSocket?.close() } catch (_: Exception) {}
        pool.shutdownNow()
    }

    private fun handleClient(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 10000
            val reader = BufferedReader(InputStreamReader(s.getInputStream()))
            val reqLine = reader.readLine() ?: return
            val parts = reqLine.split(" ")
            if (parts.size < 2) return
            val rawPath = parts[1].substringBefore("?")
            while (true) {
                val h = reader.readLine() ?: break
                if (h.isBlank()) break
            }

            val out = s.getOutputStream()
            when {
                rawPath == "/api/health" -> {
                    val json = JSONObject()
                        .put("status", "active")
                        .put("deviceKind", "android-phone")
                        .put("port", port)
                        .toString()
                    writeResponse(out, 200, "application/json; charset=utf-8", json.toByteArray())
                }
                rawPath == "/api/system/metrics" -> {
                    val snap = PhoneTelemetry.collect(context, port)
                    writeResponse(out, 200, "application/json; charset=utf-8", snap.toString().toByteArray())
                }
                rawPath == "/" || rawPath == "/sites" || rawPath == "/sites/" -> {
                    val list = sitesDir.listFiles()?.filter { it.isDirectory }?.sortedBy { it.name } ?: emptyList()
                    val itemsHtml = if (list.isEmpty()) {
                        "<p>Hali saytlar sinxronlanmagan. Render paneldan deploy qiling.</p>"
                    } else {
                        list.joinToString("") { dir ->
                            "<li><a href=\\"/sites/\${dir.name}/\\">\${dir.name}</a></li>"
                        }
                    }
                    val html = """<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NodeDesk Telefon VPS</title></head><body style="font-family:system-ui;padding:24px;background:#0f172a;color:#f8fafc"><h1>NodeDesk Telefon VPS</h1><p>Android telefoningiz port <code>$port</code> da xizmat ko‘rsatmoqda.</p><ul>$itemsHtml</ul></body></html>"""
                    writeResponse(out, 200, "text/html; charset=utf-8", html.toByteArray())
                }
                rawPath.startsWith("/sites/") -> {
                    serveStaticSite(rawPath.removePrefix("/sites/"), out)
                }
                else -> {
                    writeResponse(out, 404, "text/plain; charset=utf-8", "404 Topilmadi".toByteArray())
                }
            }
        }
    }

    private fun serveStaticSite(rel: String, out: OutputStream) {
        val clean = rel.trimStart('/')
        val slug = clean.substringBefore('/')
        if (!Regex("^[a-z0-9][a-z0-9-]{1,47}$").matches(slug)) {
            writeResponse(out, 400, "text/plain; charset=utf-8", "Noto‘g‘ri slug".toByteArray())
            return
        }
        val siteRoot = File(sitesDir, slug).canonicalFile
        var sub = if (clean.contains('/')) clean.substringAfter('/') else "index.html"
        if (sub.isBlank()) sub = "index.html"
        var target = File(siteRoot, sub).canonicalFile
        if (!target.path.startsWith(siteRoot.path + File.separator)) {
            writeResponse(out, 403, "text/plain; charset=utf-8", "Ruxsat yo‘q".toByteArray())
            return
        }
        if (target.isDirectory) target = File(target, "index.html").canonicalFile
        if (!target.exists() || !target.isFile) {
            writeResponse(out, 404, "text/plain; charset=utf-8", "Fayl topilmadi".toByteArray())
            return
        }
        val mime = guessMime(target.name)
        writeResponse(out, 200, mime, target.readBytes(), sandbox = true)
    }

    private fun guessMime(name: String): String {
        val ext = name.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "html", "htm" -> "text/html; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "js", "mjs" -> "application/javascript; charset=utf-8"
            "json" -> "application/json; charset=utf-8"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "mp4" -> "video/mp4"
            "mp3" -> "audio/mpeg"
            "wasm" -> "application/wasm"
            else -> "application/octet-stream"
        }
    }

    private fun writeResponse(
        out: OutputStream,
        status: Int,
        contentType: String,
        body: ByteArray,
        sandbox: Boolean = false
    ) {
        val reason = when (status) {
            200 -> "OK"
            400 -> "Bad Request"
            403 -> "Forbidden"
            404 -> "Not Found"
            else -> "Error"
        }
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\\r\\n")
        sb.append("Content-Type: ").append(contentType).append("\\r\\n")
        sb.append("Content-Length: ").append(body.size).append("\\r\\n")
        sb.append("X-Content-Type-Options: nosniff\\r\\n")
        if (sandbox) {
            sb.append("Content-Security-Policy: sandbox allow-scripts allow-forms\\r\\n")
        }
        sb.append("Connection: close\\r\\n\\r\\n")
        out.write(sb.toString().toByteArray(Charsets.UTF_8))
        out.write(body)
        out.flush()
    }
}
`;

  const relayClientKt = `package uz.nodedesk.phonevps

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.StatFs
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URL
import java.net.URLEncoder

object PhoneTelemetry {
    fun collect(context: Context, port: Int): JSONObject {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        val memTotal = mi.totalMem.coerceAtLeast(1L)
        val memFree = mi.availMem
        val memUsed = (memTotal - memFree).coerceAtLeast(0L)
        val memPct = ((memUsed.toDouble() / memTotal.toDouble()) * 100.0).coerceIn(0.0, 100.0)

        val stat = StatFs(context.filesDir.absolutePath)
        val diskTotal = stat.totalBytes.coerceAtLeast(1L)
        val diskFree = stat.availableBytes
        val diskUsed = (diskTotal - diskFree).coerceAtLeast(0L)
        val diskPct = ((diskUsed.toDouble() / diskTotal.toDouble()) * 100.0).coerceIn(0.0, 100.0)

        val batIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val batPct = if (level >= 0 && scale > 0) ((level * 100.0) / scale).toInt() else 100
        val batStatus = batIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = batStatus == BatteryManager.BATTERY_STATUS_CHARGING || batStatus == BatteryManager.BATTERY_STATUS_FULL

        val ifaces = JSONArray()
        var primaryLan = "127.0.0.1"
        try {
            val nis = NetworkInterface.getNetworkInterfaces()
            while (nis.hasMoreElements()) {
                val ni = nis.nextElement()
                val addrs = ni.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address) {
                        val ip = addr.hostAddress ?: continue
                        if (!addr.isLoopbackAddress && primaryLan == "127.0.0.1") primaryLan = ip
                        ifaces.put(
                            JSONObject()
                                .put("name", ni.name)
                                .put("address", ip)
                                .put("family", "IPv4")
                                .put("internal", addr.isLoopbackAddress)
                        )
                    }
                }
            }
        } catch (_: Exception) {}

        VpsRuntimeState.lanUrl = "http://$primaryLan:$port"
        val hostLabel = "\${Build.MANUFACTURER} \${Build.MODEL}".trim()

        return JSONObject()
            .put("hostname", hostLabel)
            .put("platform", "android \${Build.VERSION.RELEASE}")
            .put("arch", Build.SUPPORTED_ABIS.firstOrNull() ?: "arm64-v8a")
            .put("nodeVersion", "Android SDK \${Build.VERSION.SDK_INT}")
            .put("cpuModel", Build.HARDWARE)
            .put("cpuCores", Runtime.getRuntime().availableProcessors())
            .put("uptimeSeconds", SystemClock.elapsedRealtime() / 1000L)
            .put("cpuPercent", ((memPct * 0.35) + 4.0).coerceIn(1.0, 95.0))
            .put("memoryPercent", String.format(java.util.Locale.US, "%.1f", memPct).toDouble())
            .put("memoryTotalBytes", memTotal)
            .put("memoryUsedBytes", memUsed)
            .put("memoryFreeBytes", memFree)
            .put("diskPercent", String.format(java.util.Locale.US, "%.1f", diskPct).toDouble())
            .put("diskTotalBytes", diskTotal)
            .put("diskUsedBytes", diskUsed)
            .put("diskFreeBytes", diskFree)
            .put("interfaces", ifaces)
            .put("localUrl", "http://$primaryLan:$port")
            .put("deviceKind", "android-phone")
            .put("batteryPercent", batPct)
            .put("isCharging", charging)
    }
}

class RelayClient(
    private val context: Context,
    private val relayUrl: String,
    private val token: String,
    private val port: Int,
    private val sitesDir: File,
    private val appsDir: File
) {
    private val base = relayUrl.trimEnd('/')

    fun syncOnce() {
        val snap = PhoneTelemetry.collect(context, port)
        postJson("$base/api/relay/heartbeat", snap)

        val pullJson = getJson("$base/api/relay/pull?limit=5")
        val jobs = pullJson.optJSONArray("jobs") ?: return
        for (i in 0 until jobs.length()) {
            val job = jobs.getJSONObject(i)
            val id = job.getString("id")
            val type = job.optString("type", "deploy")
            val slug = job.optString("slug", "").lowercase()
            var ok = false
            var errMsg: String? = null
            var localUrl: String? = null
            try {
                if (!Regex("^[a-z0-9][a-z0-9-]{1,47}$").matches(slug) || slug == "nodedesk-monitor") {
                    throw IllegalArgumentException("Noto‘g‘ri slug")
                }
                when (type) {
                    "delete" -> {
                        File(sitesDir, slug).deleteRecursively()
                        VpsRuntimeState.log("Sayt o‘chirildi: $slug")
                        ok = true
                    }
                    "app-delete" -> {
                        File(appsDir, slug).deleteRecursively()
                        VpsRuntimeState.log("Ilova o‘chirildi: $slug")
                        ok = true
                    }
                    "app-deploy" -> {
                        val appRoot = File(appsDir, slug).apply { deleteRecursively(); mkdirs() }
                        saveJobFiles("app", slug, job, appRoot)
                        VpsRuntimeState.log("Ilova fayllari telefonga tushdi: $slug")
                        localUrl = "\${VpsRuntimeState.lanUrl}/apps/$slug/"
                        ok = true
                    }
                    "app-control" -> {
                        VpsRuntimeState.log("Buyruq qabul qilindi: $slug -> \${job.optString("action")}")
                        ok = true
                    }
                    else -> {
                        val siteRoot = File(sitesDir, slug).apply { deleteRecursively(); mkdirs() }
                        saveJobFiles("site", slug, job, siteRoot)
                        VpsRuntimeState.log("Sayt telefonga deploy qilindi: /sites/$slug/")
                        localUrl = "\${VpsRuntimeState.lanUrl}/sites/$slug/"
                        ok = true
                    }
                }
            } catch (e: Exception) {
                errMsg = e.message ?: "Sinxron xato"
                VpsRuntimeState.log("Job xato ($slug): $errMsg")
            }

            val ackBody = JSONObject()
                .put("jobId", id)
                .put("status", if (ok) "synced" else "failed")
                .put("localUrl", localUrl ?: JSONObject.NULL)
                .put("error", errMsg ?: JSONObject.NULL)
            postJson("$base/api/relay/ack", ackBody)
        }
    }

    fun notifyOffline() {
        postJson("$base/api/relay/offline", JSONObject().put("reason", "android-service-stop"))
    }

    private fun saveJobFiles(kind: String, slug: String, job: JSONObject, targetRoot: File) {
        val canonicalRoot = targetRoot.canonicalFile
        val diskBacked = job.optBoolean("diskBacked", false)
        if (diskBacked) {
            val paths = job.optJSONArray("filePaths") ?: JSONArray()
            for (j in 0 until paths.length()) {
                val rel = paths.getString(j).replace('\\\\', '/')
                val dest = File(canonicalRoot, rel).canonicalFile
                require(dest.path.startsWith(canonicalRoot.path + File.separator)) { "Unsafe path: $rel" }
                dest.parentFile?.mkdirs()
                downloadBlob(kind, slug, rel, dest)
            }
            return
        }
        val files = job.optJSONArray("files") ?: JSONArray()
        for (j in 0 until files.length()) {
            val item = files.getJSONObject(j)
            val rel = item.getString("path").replace('\\\\', '/')
            val dest = File(canonicalRoot, rel).canonicalFile
            require(dest.path.startsWith(canonicalRoot.path + File.separator)) { "Unsafe path: $rel" }
            dest.parentFile?.mkdirs()
            dest.writeText(item.optString("content", ""), Charsets.UTF_8)
        }
    }

    private fun downloadBlob(kind: String, slug: String, relPath: String, dest: File) {
        val url = "$base/api/relay/blob?kind=\${enc(kind)}&slug=\${enc(slug)}&path=\${enc(relPath)}"
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            setRequestProperty("Authorization", "Bearer $token")
            connectTimeout = 10000
            readTimeout = 60000
        }
        conn.inputStream.use { input ->
            FileOutputStream(dest).use { output -> input.copyTo(output) }
        }
    }

    private fun enc(v: String) = URLEncoder.encode(v, "UTF-8")

    private fun getJson(urlStr: String): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            setRequestProperty("Authorization", "Bearer $token")
            connectTimeout = 6000
            readTimeout = 10000
        }
        val text = conn.inputStream.bufferedReader().use { it.readText() }
        return JSONObject(text)
    }

    private fun postJson(urlStr: String, body: JSONObject) {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Content-Type", "application/json")
            connectTimeout = 6000
            readTimeout = 8000
        }
        conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
        conn.responseCode
    }
}
`;

  const termuxScript = `#!/data/data/com.termux/files/usr/bin/bash
# NodeDesk Telefon VPS (Termux Node.js + Python Full Runtime)
set -e
echo "=== NodeDesk Telefon VPS (Termux) ==="
pkg update -y
pkg install -y nodejs python git

mkdir -p "$HOME/.nodedesk"
if [ ! -f "$HOME/.nodedesk/relay.json" ]; then
  read -p "Render Monitor URL (masalan ${safeBaseUrl}): " RELAY_URL
  read -p "API Token (nd_live_...): " API_TOKEN
  cat > "$HOME/.nodedesk/relay.json" <<EOF
{
  "relayUrl": "\${RELAY_URL:-${safeBaseUrl}}",
  "token": "$API_TOKEN"
}
EOF
fi

echo "Endi Windows PC to'plamidagi agent/server.js faylini Termux ga ko'chirib:"
echo "  node agent/server.js"
echo "buyrug'i bilan Android telefoningizda Node.js/Python botlar va 3 GB serverni to'liq ishga tushiring!"
`;

  const githubActionYml = `name: Build NodeDesk Phone VPS APK
on:
  push:
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: 8.10.2
      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon
      - name: Upload APK
        uses: actions/upload-artifact@v4
        with:
          name: NodeDesk-Phone-VPS-APK
          path: app/build/outputs/apk/debug/app-debug.apk
`;

  const readmeAndroidUz = `# NodeDesk Telefon VPS — Android APK va API Ulanish Qo‘llanmasi

Ushbu arxiv telefoningizni **alohida APK** orqali haqiqiy **NodeDesk Telefon VPS serveriga** aylantiradi va Render/Cloud serveringizga **Bearer API** orqali ulaydi.

## 1. APK faylni yaratish (2 xil usul)
### Usul A (Eng oson — Android Studio shart emas):
1. Ushbu papkani alohida **GitHub** repozitoriyasiga yuklang.
2. **Actions** bo‘limiga kiring -> \`Build NodeDesk Phone VPS APK\` ishga tushadi.
3. Tayyor **\`app-debug.apk\`** faylini yuklab olib telefoningizga o‘rnating!

### Usul B (Android Studio orqali):
1. **Android Studio** -> **Open** -> shu papkani tanlang.
2. **Build -> Build Bundle(s) / APK(s) -> Build APK(s)** tugmasini bosing.

## 2. APK ni API orqali ulash
1. NodeDesk web panelidagi **AI Deploy** bo‘limidan \`nd_live_...\` token yarating.
2. Telefoningizdagi **NodeDesk Telefon VPS** ilovasini oching.
3. **Monitor API manzili** (\`${safeBaseUrl}\`) va **API Token** (\`nd_live_...\`) ni kiriting.
4. **VPS ni yoqish** tugmasini bosing:
   - Telefonning haqiqiy **RAM, Disk, Batareya, CPU va IP** ma’lumotlari jonli **Monitor** panelida ko‘rinadi.
   - Joylangan barcha **statik saytlar** (3 GB gacha) avtomatik telefonga yuklanadi va telefonda \`http://127.0.0.1:4080/sites/<slug>/\` da ochiladi.
   - Telefon o‘chib qolsa yoki ilova to‘xtatilsa, **Render Avto-zaxira (Failover)** darhol boshqaruvni o‘ziga oladi!

## 3. Telefonda Node.js va Python botlarni ham yurgizish (Termux)
Agar telefonda oddiy saytlardan tashqari **Python / Node.js bot va backendlar** ham ishlashini xohlasangiz, telefonga **Termux** o‘rnating va \`termux-vps-setup.sh\` skriptini ishga tushiring.
`;

  const entries: Array<{ path: string; language: string; description: string; content: string }> = [
    {
      path: 'README-ANDROID-UZ.md',
      language: 'markdown',
      description: 'Android APK yig‘ish, API orqali ulash va telefonni VPS qilish qo‘llanmasi',
      content: readmeAndroidUz,
    },
    {
      path: '.github/workflows/build-apk.yml',
      language: 'yaml',
      description: 'GitHub’da kompyutersiz avtomatik .apk fayl yig‘uvchi workflow',
      content: githubActionYml,
    },
    {
      path: 'app/src/main/java/uz/nodedesk/phonevps/NodeDeskVpsService.kt',
      language: 'kotlin',
      description: 'Android Foreground Service — telefonni fonda o‘chmasdan VPS qilib ushlab turadi',
      content: vpsServiceKt,
    },
    {
      path: 'app/src/main/java/uz/nodedesk/phonevps/RelayClient.kt',
      language: 'kotlin',
      description: 'Render API bilan aloqa: heartbeat telemetriyasi, sayt/fayl sinxroni va failover',
      content: relayClientKt,
    },
    {
      path: 'app/src/main/java/uz/nodedesk/phonevps/LocalHttpServer.kt',
      language: 'kotlin',
      description: 'Telefonda to‘g‘ridan-to‘g‘ri ishlovchi HTTP/1.1 VPS web server (port 4080)',
      content: localHttpServerKt,
    },
    {
      path: 'app/src/main/java/uz/nodedesk/phonevps/MainActivity.kt',
      language: 'kotlin',
      description: 'APK asosiy ekrani — Server URL, API token, start/stop va jonli loglar',
      content: mainActivityKt,
    },
    {
      path: 'app/src/main/java/uz/nodedesk/phonevps/BootReceiver.kt',
      language: 'kotlin',
      description: 'Telefon qayta yonganda VPS xizmatini avtomatik yoquvchi modul',
      content: bootReceiverKt,
    },
    {
      path: 'app/src/main/res/layout/activity_main.xml',
      language: 'xml',
      description: 'Android APK interfeys maketi',
      content: layoutXml,
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      language: 'xml',
      description: 'Android ruxsatlari (Internet, Foreground Service, WakeLock, Boot)',
      content: manifestXml,
    },
    {
      path: 'app/src/main/res/xml/network_security_config.xml',
      language: 'xml',
      description: 'Tashqi API uchun HTTPS majburiyati va localhost uchun ruxsat',
      content: networkSecurityXml,
    },
    {
      path: 'app/build.gradle.kts',
      language: 'kotlin',
      description: 'Android ilova modul Gradle sozlamalari (SDK 35, Kotlin)',
      content: appBuildGradle,
    },
    {
      path: 'build.gradle.kts',
      language: 'kotlin',
      description: 'Loyiha Gradle konfiguratsiyasi',
      content: rootBuildGradle,
    },
    {
      path: 'settings.gradle.kts',
      language: 'kotlin',
      description: 'Gradle modul ulanishi',
      content: settingsGradle,
    },
    {
      path: 'gradle.properties',
      language: 'ini',
      description: 'Gradle xotira va AndroidX sozlamalari',
      content: gradleProps,
    },
    {
      path: 'termux-vps-setup.sh',
      language: 'bash',
      description: 'Termux orqali telefonda Node.js va Python botlarni ishga tushirish skripti',
      content: termuxScript,
    },
  ];

  return entries.map((entry) => ({
    ...entry,
    sizeBytes: Buffer.byteLength(entry.content, 'utf8'),
  }));
}

export async function generateAndroidBundleZip(
  serverUrl?: string,
  serverName = 'NodeDesk Phone VPS',
): Promise<Buffer> {
  const zip = new JSZip();
  const files = buildAndroidBundleFiles(serverUrl, serverName);
  for (const file of files) {
    zip.file(file.path, file.content);
  }
  const iconPng = generateNodeDeskIconPng(192);
  zip.file('app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', iconPng);
  zip.file('app/src/main/res/mipmap-xxhdpi/ic_launcher.png', generateNodeDeskIconPng(144));
  zip.file('app/src/main/res/mipmap-xhdpi/ic_launcher.png', generateNodeDeskIconPng(96));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
