package com.cadencevoice.overlay

import org.json.JSONArray
import org.json.JSONObject
import java.io.DataOutputStream
import java.io.File
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

object CadenceDictationEngine {
  private val BRAND_VOCAB = listOf(
    "Cadence", "Claude", "Anthropic", "OpenAI", "ChatGPT",
    "Wispr Flow", "Groq", "Deepgram", "GitHub", "TypeScript",
    "Apple Silicon", "Supabase"
  )

  fun processAudioFile(file: File, config: OverlaySettingsSnapshot): String {
    if (!file.exists() || file.length() < 512) {
      throw IllegalStateException("No speech recorded.")
    }
    val raw = when (config.provider.lowercase()) {
      "deepgram" -> transcribeDeepgram(file, config)
      "openai" -> transcribeWhisperMultipart(
        file,
        "https://api.openai.com/v1/audio/transcriptions",
        config.voiceModel.ifBlank { "whisper-1" },
        config.voiceApiKey,
        config,
      )
      else -> transcribeWhisperMultipart(
        file,
        "https://api.groq.com/openai/v1/audio/transcriptions",
        config.voiceModel.ifBlank { "whisper-large-v3-turbo" },
        config.voiceApiKey,
        config,
      )
    }.trim()

    if (raw.isEmpty()) return ""

    val polished = if (config.cleanupEnabled && config.cleanupProvider != "off" && config.cleanupModel != "off") {
      runCleanup(raw, config)
    } else {
      raw
    }

    return applyDictionary(polished, config.dictionary).trim()
  }

  private fun transcribeWhisperMultipart(
    file: File,
    endpoint: String,
    model: String,
    apiKey: String,
    config: OverlaySettingsSnapshot,
  ): String {
    if (apiKey.isBlank()) throw IllegalStateException("Missing ${config.provider.uppercase()} API key.")

    val boundary = "----CadenceBoundary${UUID.randomUUID().toString().replace("-", "")}"
    val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      doOutput = true
      connectTimeout = 15_000
      readTimeout = 35_000
      setRequestProperty("Authorization", "Bearer ${apiKey.trim()}")
      setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
    }

    DataOutputStream(conn.outputStream).use { out ->
      fun writeField(name: String, value: String) {
        out.writeBytes("--$boundary\r\n")
        out.writeBytes("Content-Disposition: form-data; name=\"$name\"\r\n\r\n")
        out.write(value.toByteArray(Charsets.UTF_8))
        out.writeBytes("\r\n")
      }

      writeField("model", model)
      writeField("response_format", "json")
      if (config.language != "auto" && config.language.isNotBlank()) {
        writeField("language", config.language)
      }
      val terms = (config.vocabulary + BRAND_VOCAB).distinct().take(25)
      if (terms.isNotEmpty()) {
        writeField("prompt", "Vocabulary & proper nouns: ${terms.joinToString(", ")}.")
      }

      out.writeBytes("--$boundary\r\n")
      out.writeBytes("Content-Disposition: form-data; name=\"file\"; filename=\"recording.m4a\"\r\n")
      out.writeBytes("Content-Type: audio/mp4\r\n\r\n")
      FileInputStream(file).use { fis ->
        val buf = ByteArray(8192)
        var len: Int
        while (fis.read(buf).also { len = it } != -1) {
          out.write(buf, 0, len)
        }
      }
      out.writeBytes("\r\n--$boundary--\r\n")
      out.flush()
    }

    val status = conn.responseCode
    val body = (if (status in 200..299) conn.inputStream else conn.errorStream)
      ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
    if (status !in 200..299) {
      throw IllegalStateException("Transcription failed ($status): $body")
    }
    return JSONObject(body).optString("text", "")
  }

  private fun transcribeDeepgram(file: File, config: OverlaySettingsSnapshot): String {
    if (config.voiceApiKey.isBlank()) throw IllegalStateException("Missing Deepgram API key.")
    val model = config.voiceModel.ifBlank { "nova-3" }
    val sb = StringBuilder("https://api.deepgram.com/v1/listen?model=")
    sb.append(URLEncoder.encode(model, "UTF-8"))
    sb.append("&smart_format=true&punctuate=true")
    if (config.language != "auto" && config.language.isNotBlank()) {
      sb.append("&language=").append(URLEncoder.encode(config.language, "UTF-8"))
    }
    val terms = (config.vocabulary + BRAND_VOCAB).distinct().take(20)
    for (term in terms) {
      sb.append("&keywords=").append(URLEncoder.encode(term, "UTF-8"))
    }

    val conn = (URL(sb.toString()).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      doOutput = true
      connectTimeout = 15_000
      readTimeout = 35_000
      setRequestProperty("Authorization", "Token ${config.voiceApiKey.trim()}")
      setRequestProperty("Content-Type", "audio/mp4")
    }
    conn.outputStream.use { out ->
      FileInputStream(file).use { fis ->
        val buf = ByteArray(8192)
        var len: Int
        while (fis.read(buf).also { len = it } != -1) {
          out.write(buf, 0, len)
        }
      }
      out.flush()
    }

    val status = conn.responseCode
    val body = (if (status in 200..299) conn.inputStream else conn.errorStream)
      ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
    if (status !in 200..299) {
      throw IllegalStateException("Deepgram failed ($status): $body")
    }
    return JSONObject(body)
      .optJSONObject("results")
      ?.optJSONArray("channels")
      ?.optJSONObject(0)
      ?.optJSONArray("alternatives")
      ?.optJSONObject(0)
      ?.optString("transcript", "") ?: ""
  }

  private fun runCleanup(rawText: String, config: OverlaySettingsSnapshot): String {
    val provider = config.cleanupProvider.ifBlank { "groq" }.lowercase()
    val apiKey = config.cleanupApiKey.ifBlank { config.voiceApiKey }.trim()
    if (provider != "custom" && apiKey.isEmpty()) return rawText

    val systemPrompt = buildString {
      append("You are a precision voice dictation editor. Clean up the raw transcript inside <transcript> tags:\n")
      append("1. Fix capitalization, punctuation, and grammar.\n")
      append("2. Remove filler words (um, uh, like, you know) and false starts.\n")
      append("3. Preserve exact brand/tech spelling (Claude, Anthropic, Wispr Flow, GitHub, Cadence).\n")
      append("4. Format enumerated items ('point-wise', 'first... second...') cleanly as numbered lists.\n")
      append("5. Return ONLY the final text with zero commentary or XML tags.")
      if (config.intensity == "low") {
        append("\nApply minimal edits preserving original wording.")
      } else if (config.intensity == "high") {
        append("\nStreamline phrasing into crisp clear prose while preserving every fact.")
      }
      val vocab = (config.vocabulary + BRAND_VOCAB).distinct().take(30)
      if (vocab.isNotEmpty()) {
        append("\nPreferred vocabulary: ${vocab.joinToString(", ")}.")
      }
      if (config.customPrompt.isNotBlank()) {
        append("\nUser instruction: ${config.customPrompt}")
      }
    }

    val userMessage = "<transcript>\n$rawText\n</transcript>"

    return try {
      val result = when (provider) {
        "anthropic" -> callAnthropic(apiKey, config.cleanupModel, systemPrompt, userMessage)
        "google" -> callGemini(apiKey, config.cleanupModel, systemPrompt, userMessage)
        else -> {
          val url = when (provider) {
            "groq" -> "https://api.groq.com/openai/v1/chat/completions"
            "mistral" -> "https://api.mistral.ai/v1/chat/completions"
            "openrouter" -> "https://openrouter.ai/api/v1/chat/completions"
            "custom" -> "${config.customServerUrl.trim().trimEnd('/').removeSuffix("/v1")}/v1/chat/completions"
            else -> "https://api.openai.com/v1/chat/completions"
          }
          callOpenAiCompatible(url, apiKey, config.cleanupModel, systemPrompt, userMessage)
        }
      }
      result
        .replace(Regex("^</?transcript>\\s*", RegexOption.IGNORE_CASE), "")
        .replace(Regex("\\s*</?transcript>$", RegexOption.IGNORE_CASE), "")
        .trim()
        .ifBlank { rawText }
    } catch (_: Exception) {
      rawText
    }
  }

  private fun callOpenAiCompatible(
    endpoint: String,
    apiKey: String,
    model: String,
    systemPrompt: String,
    userMessage: String,
  ): String {
    val payload = JSONObject().apply {
      put("model", model.ifBlank { "llama-3.1-8b-instant" })
      put("temperature", 0.1)
      put(
        "messages",
        JSONArray().apply {
          put(JSONObject().put("role", "system").put("content", systemPrompt))
          put(JSONObject().put("role", "user").put("content", userMessage))
        },
      )
    }
    val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      doOutput = true
      connectTimeout = 12_000
      readTimeout = 25_000
      setRequestProperty("Content-Type", "application/json")
      if (apiKey.isNotEmpty()) setRequestProperty("Authorization", "Bearer $apiKey")
    }
    conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
    if (conn.responseCode !in 200..299) return ""
    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
    return JSONObject(body)
      .optJSONArray("choices")
      ?.optJSONObject(0)
      ?.optJSONObject("message")
      ?.optString("content", "") ?: ""
  }

  private fun callAnthropic(
    apiKey: String,
    model: String,
    systemPrompt: String,
    userMessage: String,
  ): String {
    val payload = JSONObject().apply {
      put("model", model.ifBlank { "claude-3-5-haiku-latest" })
      put("max_tokens", 2048)
      put("temperature", 0.1)
      put("system", systemPrompt)
      put(
        "messages",
        JSONArray().put(JSONObject().put("role", "user").put("content", userMessage)),
      )
    }
    val conn = (URL("https://api.anthropic.com/v1/messages").openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      doOutput = true
      connectTimeout = 12_000
      readTimeout = 25_000
      setRequestProperty("Content-Type", "application/json")
      setRequestProperty("x-api-key", apiKey)
      setRequestProperty("anthropic-version", "2023-06-01")
    }
    conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
    if (conn.responseCode !in 200..299) return ""
    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
    return JSONObject(body).optJSONArray("content")?.optJSONObject(0)?.optString("text", "") ?: ""
  }

  private fun callGemini(
    apiKey: String,
    model: String,
    systemPrompt: String,
    userMessage: String,
  ): String {
    val cleanModel = model.removePrefix("models/").ifBlank { "gemini-2.0-flash" }
    val endpoint = "https://generativelanguage.googleapis.com/v1beta/models/${URLEncoder.encode(cleanModel, "UTF-8")}:generateContent?key=${URLEncoder.encode(apiKey, "UTF-8")}"
    val payload = JSONObject().apply {
      put(
        "systemInstruction",
        JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemPrompt))),
      )
      put(
        "contents",
        JSONArray().put(
          JSONObject()
            .put("role", "user")
            .put("parts", JSONArray().put(JSONObject().put("text", userMessage))),
        ),
      )
      put("generationConfig", JSONObject().put("temperature", 0.1))
    }
    val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      doOutput = true
      connectTimeout = 12_000
      readTimeout = 25_000
      setRequestProperty("Content-Type", "application/json")
    }
    conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
    if (conn.responseCode !in 200..299) return ""
    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
    return JSONObject(body)
      .optJSONArray("candidates")
      ?.optJSONObject(0)
      ?.optJSONObject("content")
      ?.optJSONArray("parts")
      ?.optJSONObject(0)
      ?.optString("text", "") ?: ""
  }

  private fun applyDictionary(text: String, dictionary: List<Pair<String, String>>): String {
    if (text.isBlank() || dictionary.isEmpty()) return text
    var out = text
    for ((key, replacement) in dictionary.sortedByDescending { it.first.length }) {
      val rx = Regex("\\b${Regex.escape(key)}\\b", RegexOption.IGNORE_CASE)
      out = out.replace(rx, replacement)
    }
    return out
  }
}
