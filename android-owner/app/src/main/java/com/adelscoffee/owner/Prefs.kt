package com.adelscoffee.owner

import android.content.Context

object Prefs {
    private const val NAME = "adels_owner_prefs"
    private const val KEY_URL = "server_url"
    private const val KEY_PIN = "admin_pin"
    private const val KEY_ALERTS = "alerts_enabled"

    private fun sp(ctx: Context) = ctx.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    fun serverUrl(ctx: Context): String = sp(ctx).getString(KEY_URL, "")?.trim()?.trimEnd('/') ?: ""

    fun adminPin(ctx: Context): String = sp(ctx).getString(KEY_PIN, "1234")?.trim() ?: "1234"

    fun alertsEnabled(ctx: Context): Boolean = sp(ctx).getBoolean(KEY_ALERTS, true)

    fun save(ctx: Context, url: String, pin: String, alerts: Boolean) {
        var clean = url.trim().trimEnd('/')
        if (clean.isNotEmpty() && !clean.startsWith("http://") && !clean.startsWith("https://")) {
            clean = "https://$clean"
        }
        sp(ctx).edit()
            .putString(KEY_URL, clean)
            .putString(KEY_PIN, pin.trim().ifEmpty { "1234" })
            .putBoolean(KEY_ALERTS, alerts)
            .apply()
    }
}
