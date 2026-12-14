package com.cadencevoice.overlay

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class OverlaySettingsSnapshot(
  val enabled: Boolean = true,
  val mode: String = "tap", // "tap" | "hold"
  val visibility: String = "typing", // "typing" | "always"
  val provider: String = "groq", // "groq" | "openai" | "deepgram"
  val voiceModel: String = "whisper-large-v3-turbo",
  val voiceApiKey: String = "",
  val cleanupEnabled: Boolean = true,
  val cleanupProvider: String = "groq",
  val cleanupModel: String = "llama-3.1-8b-instant",
  val cleanupApiKey: String = "",
  val customServerUrl: String = "",
  val intensity: String = "medium",
  val customPrompt: String = "",
  val language: String = "auto",
  val personalTone: String = "off",
  val workTone: String = "off",
  val emailTone: String = "off",
  val overallTone: String = "neutral",
  val vocabulary: List<String> = emptyList(),
  val dictionary: List<Pair<String, String>> = emptyList(),
  val isDark: Boolean = true,
)

object CadenceOverlayConfig {
  private const val PREFS_NAME = "cadence_overlay_prefs"
  private const val KEY_CONFIG_JSON = "config_json"
  private const val KEY_PENDING_HISTORY = "pending_history_json"
  private const val KEY_POS_X = "pos_x"
  private const val KEY_POS_Y = "pos_y"

  @Volatile
  var inAppForeground: Boolean = true

  fun saveConfigJson(context: Context, json: String) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_CONFIG_JSON, json)
      .apply()
  }

  fun updateModeAndVisibility(context: Context, mode: String, visibility: String) {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_CONFIG_JSON, null)
    val obj = try {
      if (raw.isNullOrBlank()) JSONObject() else JSONObject(raw)
    } catch (_: Exception) {
      JSONObject()
    }
    obj.put("mode", mode)
    obj.put("visibility", visibility)
    prefs.edit().putString(KEY_CONFIG_JSON, obj.toString()).apply()
  }

  fun loadSnapshot(context: Context): OverlaySettingsSnapshot {
    val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .getString(KEY_CONFIG_JSON, null)
    if (raw.isNullOrBlank()) return OverlaySettingsSnapshot()

    return try {
      val o = JSONObject(raw)
      val vocabArr = o.optJSONArray("vocabulary") ?: JSONArray()
      val vocabList = buildList {
        for (i in 0 until vocabArr.length()) {
          val item = vocabArr.optString(i).trim()
          if (item.isNotEmpty()) add(item)
        }
      }
      val dictArr = o.optJSONArray("dictionary") ?: JSONArray()
      val dictList = buildList {
        for (i in 0 until dictArr.length()) {
          val item = dictArr.optJSONObject(i) ?: continue
          val k = item.optString("key").trim()
          val v = item.optString("value")
          if (k.isNotEmpty()) add(k to v)
        }
      }

      OverlaySettingsSnapshot(
        enabled = o.optBoolean("enabled", true),
        mode = o.optString("mode", "tap").ifBlank { "tap" },
        visibility = o.optString("visibility", "typing").ifBlank { "typing" },
        provider = o.optString("provider", "groq").ifBlank { "groq" },
        voiceModel = o.optString("voiceModel", "whisper-large-v3-turbo"),
        voiceApiKey = o.optString("voiceApiKey", ""),
        cleanupEnabled = o.optBoolean("cleanupEnabled", true),
        cleanupProvider = o.optString("cleanupProvider", "groq"),
        cleanupModel = o.optString("cleanupModel", "llama-3.1-8b-instant"),
        cleanupApiKey = o.optString("cleanupApiKey", ""),
        customServerUrl = o.optString("customServerUrl", ""),
        intensity = o.optString("intensity", "medium"),
        customPrompt = o.optString("customPrompt", ""),
        language = o.optString("language", "auto"),
        personalTone = o.optString("personalTone", "off"),
        workTone = o.optString("workTone", "off"),
        emailTone = o.optString("emailTone", "off"),
        overallTone = o.optString("overallTone", "neutral"),
        vocabulary = vocabList,
        dictionary = dictList,
        isDark = o.optBoolean("isDark", true),
      )
    } catch (_: Exception) {
      OverlaySettingsSnapshot()
    }
  }

  fun savePosition(context: Context, x: Int, y: Int) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putInt(KEY_POS_X, x)
      .putInt(KEY_POS_Y, y)
      .apply()
  }

  fun loadPosition(context: Context): Pair<Int, Int>? {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    if (!prefs.contains(KEY_POS_X) || !prefs.contains(KEY_POS_Y)) return null
    return prefs.getInt(KEY_POS_X, 0) to prefs.getInt(KEY_POS_Y, 300)
  }

  @Synchronized
  fun appendPendingHistory(context: Context, text: String, durationMs: Long) {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_PENDING_HISTORY, "[]") ?: "[]"
    val arr = try {
      JSONArray(raw)
    } catch (_: Exception) {
      JSONArray()
    }
    arr.put(
      JSONObject().apply {
        put("text", text)
        put("durationMs", durationMs)
        put("createdAt", System.currentTimeMillis())
      },
    )
    prefs.edit().putString(KEY_PENDING_HISTORY, arr.toString()).apply()
  }

  @Synchronized
  fun drainPendingHistory(context: Context): String {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_PENDING_HISTORY, "[]") ?: "[]"
    prefs.edit().putString(KEY_PENDING_HISTORY, "[]").apply()
    return raw
  }
}
