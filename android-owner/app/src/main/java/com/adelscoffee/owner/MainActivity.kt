package com.adelscoffee.owner

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipe: SwipeRefreshLayout

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setBackgroundColor(Color.parseColor("#FBF6F0"))
        }

        // Compact top bar with reload & settings button
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#4E2C19"))
            setPadding(24, 16, 24, 16)
        }
        val title = TextView(this).apply {
            text = "☕ Adel's coffee — المالك"
            setTextColor(Color.WHITE)
            textSize = 18f
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val btnReload = Button(this).apply {
            text = "تحديث"
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener { loadDashboard() }
        }
        val btnSettings = Button(this).apply {
            text = "⚙ الإعدادات"
            setTextColor(Color.parseColor("#F6BE45"))
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener { showSettingsDialog(force = false) }
        }
        topBar.addView(title)
        topBar.addView(btnReload)
        topBar.addView(btnSettings)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    val scheme = uri.scheme ?: ""
                    if (scheme == "tel" || scheme == "mailto" || uri.host?.contains("maps.google") == true) {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        return true
                    }
                    return false
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    swipe.isRefreshing = false
                }
            }
        }

        swipe = SwipeRefreshLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            addView(webView)
            setOnRefreshListener { webView.reload() }
        }

        root.addView(topBar)
        root.addView(swipe)
        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        requestNotificationPermission()

        if (Prefs.serverUrl(this).isEmpty()) {
            showSettingsDialog(force = true)
        } else {
            loadDashboard()
            syncMonitorService()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (Prefs.serverUrl(this).isNotEmpty()) {
            webView.reload()
        }
    }

    private fun loadDashboard() {
        val base = Prefs.serverUrl(this)
        if (base.isEmpty()) {
            showSettingsDialog(force = true)
            return
        }
        webView.loadUrl("$base/admin")
    }

    private fun syncMonitorService() {
        if (Prefs.serverUrl(this).isNotEmpty() && Prefs.alertsEnabled(this)) {
            OrderMonitorService.start(this)
        } else {
            OrderMonitorService.stop(this)
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
            }
        }
    }

    private fun showSettingsDialog(force: Boolean) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 32, 48, 16)
        }
        val lblUrl = TextView(this).apply { text = "رابط الموقع (Vercel URL):" }
        val inputUrl = EditText(this).apply {
            hint = "https://your-app.vercel.app"
            setText(Prefs.serverUrl(this@MainActivity))
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            textDirection = View.TEXT_DIRECTION_LTR
        }
        val lblPin = TextView(this).apply {
            text = "رمز المالك (ADMIN_PIN):"
            setPadding(0, 24, 0, 0)
        }
        val inputPin = EditText(this).apply {
            hint = "1234"
            setText(Prefs.adminPin(this@MainActivity))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            textDirection = View.TEXT_DIRECTION_LTR
        }
        val checkAlerts = CheckBox(this).apply {
            text = "تفعيل تنبيهات الطلبات في الخلفية (صوت + اهتزاز)"
            isChecked = Prefs.alertsEnabled(this@MainActivity)
            setPadding(0, 24, 0, 0)
        }

        box.addView(lblUrl)
        box.addView(inputUrl)
        box.addView(lblPin)
        box.addView(inputPin)
        box.addView(checkAlerts)

        val builder = AlertDialog.Builder(this)
            .setTitle("إعدادات تطبيق المالك")
            .setView(box)
            .setCancelable(!force)
            .setPositiveButton("حفظ وتشغيل") { _, _ ->
                Prefs.save(
                    this,
                    inputUrl.text.toString(),
                    inputPin.text.toString(),
                    checkAlerts.isChecked
                )
                loadDashboard()
                syncMonitorService()
            }
        if (!force) {
            builder.setNegativeButton("إلغاء", null)
        }
        builder.show()
    }
}
