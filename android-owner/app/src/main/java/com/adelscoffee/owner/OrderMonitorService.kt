package com.adelscoffee.owner

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * Foreground service that polls /api/admin/orders?status=active every 10 seconds
 * and triggers high-priority Android notifications with sound + vibration whenever
 * a new order arrives — even when the screen is off or the app is in the background.
 */
class OrderMonitorService : Service() {

    companion object {
        const val CHANNEL_MONITOR = "adels_monitor_channel"
        const val CHANNEL_NEW_ORDERS = "adels_new_orders_v1"
        private const val MONITOR_NOTIF_ID = 1001

        fun start(ctx: Context) {
            val intent = Intent(ctx, OrderMonitorService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent)
            } else {
                ctx.startService(intent)
            }
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, OrderMonitorService::class.java))
        }
    }

    private val scheduler = Executors.newSingleThreadScheduledExecutor()
    private var task: ScheduledFuture<*>? = null
    private val seenIds = HashSet<String>()
    private var initialized = false

    override fun onCreate() {
        super.onCreate()
        createChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notif = buildMonitorNotification("مراقبة الطلبات الجديدة مفعّلة")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(MONITOR_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(MONITOR_NOTIF_ID, notif)
        }

        seenIds.clear()
        initialized = false
        task?.cancel(true)
        task = scheduler.scheduleWithFixedDelay({ pollOnce() }, 1, 10, TimeUnit.SECONDS)
        return START_STICKY
    }

    override fun onDestroy() {
        task?.cancel(true)
        scheduler.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun pollOnce() {
        val base = Prefs.serverUrl(this)
        val pin = Prefs.adminPin(this)
        if (base.isEmpty() || !Prefs.alertsEnabled(this)) return

        var conn: HttpURLConnection? = null
        try {
            val url = URL("$base/api/admin/orders?status=active")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("x-admin-pin", pin)
                setRequestProperty("Accept", "application/json")
            }
            if (conn.responseCode != 200) return
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            val orders = json.optJSONArray("orders") ?: return

            if (!initialized) {
                for (i in 0 until orders.length()) {
                    val id = orders.getJSONObject(i).optString("id")
                    if (id.isNotEmpty()) seenIds.add(id)
                }
                initialized = true
                return
            }

            for (i in 0 until orders.length()) {
                val o = orders.getJSONObject(i)
                val id = o.optString("id")
                val status = o.optString("status")
                if (id.isEmpty() || seenIds.contains(id)) continue
                seenIds.add(id)
                if (status == "new" || status == "pending_approval") {
                    notifyNewOrder(o)
                }
            }
        } catch (_: Exception) {
            // Transient network error — will retry in 10s
        } finally {
            conn?.disconnect()
        }
    }

    private fun notifyNewOrder(o: JSONObject) {
        val number = o.optInt("number", 0)
        val shopName = o.optString("shopName", "محل")
        val location = o.optString("locationNote", "")
        val total = o.optDouble("total", 0.0)
        val linesArr = o.optJSONArray("lines")
        val summary = buildString {
            if (linesArr != null) {
                for (i in 0 until linesArr.length()) {
                    val l = linesArr.getJSONObject(i)
                    if (i > 0) append("، ")
                    append("${l.optInt("qty", 1)}× ${l.optString("nameAr", "")}")
                }
            }
            append(String.format(" · %.2f JOD", total))
            if (location.isNotEmpty()) append("\n📍 $location")
        }

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            number,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val notif = NotificationCompat.Builder(this, CHANNEL_NEW_ORDERS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("☕ طلب جديد #$number — $shopName")
            .setContentText(summary)
            .setStyle(NotificationCompat.BigTextStyle().bigText(summary))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 400, 200, 400, 200, 500))
            .setContentIntent(pi)
            .build()

        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(2000 + (number % 10000), notif)
    }

    private fun buildMonitorNotification(text: String): Notification {
        val pi = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_MONITOR)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Adel's coffee — لوحة المالك")
            .setContentText(text)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build()
    }

    private fun createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val monitor = NotificationChannel(
            CHANNEL_MONITOR,
            "مراقبة الطلبات في الخلفية",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            setShowBadge(false)
        }

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val orders = NotificationChannel(
            CHANNEL_NEW_ORDERS,
            "تنبيهات الطلبات الجديدة",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 400, 200, 400, 200, 500)
            setSound(soundUri, attrs)
        }

        nm.createNotificationChannel(monitor)
        nm.createNotificationChannel(orders)
    }
}
