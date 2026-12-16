package com.cadencevoice.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

class CadenceFloatingOverlayService : Service() {

  companion object {
    private const val CHANNEL_ID = "cadence_overlay_channel"
    private const val NOTIF_ID = 7076
    private const val ACTION_REFRESH = "com.cadencevoice.overlay.REFRESH"

    @Volatile
    private var runningInstance: CadenceFloatingOverlayService? = null

    fun startOrRefresh(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) {
        return
      }
      val inst = runningInstance
      if (inst != null) {
        inst.mainHandler.post { inst.refreshUiState() }
        return
      }
      if (!CadenceOverlayConfig.inAppForeground || !CadenceOverlayConfig.loadSnapshot().enabled ||
        context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
      val intent = Intent(context, CadenceFloatingOverlayService::class.java).apply {
        action = ACTION_REFRESH
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: Exception) {
        android.util.Log.e("CadenceOverlay", "Service start failed", e)
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, CadenceFloatingOverlayService::class.java))
    }

    fun notifyContextChanged(context: Context) {
      val inst = runningInstance ?: return
      inst.mainHandler.post { inst.refreshUiState() }
    }
  }

  private enum class BubbleState { IDLE, RECORDING, FINALIZING }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()

  private lateinit var windowManager: WindowManager
  private lateinit var rootContainer: FrameLayout
  private lateinit var layoutParams: WindowManager.LayoutParams

  private lateinit var orbView: CadenceOrbCanvasView
  private lateinit var expandedPillRow: LinearLayout
  private lateinit var pillWaveView: CadenceWaveStripView
  private lateinit var cancelCrossBtn: TextView
  private lateinit var confirmCheckBtn: TextView
  private lateinit var toastBadge: TextView
  private lateinit var quickSettingsCard: LinearLayout

  private var state: BubbleState = BubbleState.IDLE
  private var showingQuickSettings = false
  private var overlayAttached = false
  private var config = OverlaySettingsSnapshot()

  private var recorder: MediaRecorder? = null
  private var recordingFile: File? = null
  private var recordingStartedAt: Long = 0L
  private var currentAmp = 0.25f

  private val waveLoopRunnable = object : Runnable {
    override fun run() {
      if (state == BubbleState.RECORDING) {
        val amp = try {
          val maxAmp = recorder?.maxAmplitude ?: 0
          min(1f, 0.2f + (maxAmp / 16000f) * 1.4f)
        } catch (_: Exception) {
          0.25f
        }
        currentAmp += (amp - currentAmp) * 0.35f
        orbView.waveAmp = currentAmp
        orbView.invalidate()
        pillWaveView.waveAmp = currentAmp
        pillWaveView.invalidate()
        mainHandler.postDelayed(this, 45L)
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    runningInstance = this
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    createNotificationChannel()
    if (!startForegroundSafe()) {
      runningInstance = null
      stopSelf()
      return
    }
    buildOverlayViews()
    refreshUiState()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (::rootContainer.isInitialized) refreshUiState()
    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    super.onDestroy()
    runningInstance = null
    mainHandler.removeCallbacksAndMessages(null)
    stopHardwareRecorder(discard = true)
    if (overlayAttached) {
      try {
        windowManager.removeView(rootContainer)
      } catch (_: Exception) {
      }
      overlayAttached = false
    }
    worker.shutdownNow()
  }

  private fun dp(value: Float): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics).toInt()

  private fun startForegroundSafe(): Boolean {
    val openIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pi = PendingIntent.getActivity(
      this,
      0,
      openIntent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    val notification = builder
      .setContentTitle("Cadence Voice Ready")
      .setContentText("Floating orb active for instant voice dictation")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentIntent(pi)
      .setOngoing(true)
      .build()

    // Request mic access while Cadence is visible, before switching apps.
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        var types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
          types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        }
        startForeground(NOTIF_ID, notification, types)
      } else {
        startForeground(NOTIF_ID, notification)
      }
      true
    } catch (e: Exception) {
      android.util.Log.e("CadenceOverlay", "Microphone service unavailable", e)
      false
    }
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
        val ch = NotificationChannel(
          CHANNEL_ID,
          "Cadence Floating Voice Orb",
          NotificationManager.IMPORTANCE_LOW,
        ).apply {
          description = "Keeps the floating dictation orb ready across apps"
          setShowBadge(false)
        }
        mgr.createNotificationChannel(ch)
      }
    }
  }

  private fun buildOverlayViews() {
    rootContainer = FrameLayout(this)

    val dm = resources.displayMetrics
    val saved = CadenceOverlayConfig.loadPosition(this)
    val startX = saved?.first ?: (dm.widthPixels - dp(56f) - dp(14f))
    val startY = saved?.second ?: (dm.heightPixels / 2 - dp(28f))

    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

    layoutParams = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = startX
      y = startY
    }

    val col = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
    }

    // Toast feedback pill above orb
    toastBadge = TextView(this).apply {
      visibility = View.GONE
      textSize = 11f
      setPadding(dp(12f), dp(5f), dp(12f), dp(5f))
      elevation = dp(6f).toFloat()
    }
    col.addView(
      toastBadge,
      LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
      ).apply { bottomMargin = dp(6f) },
    )

    val mainRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    orbView = CadenceOrbCanvasView(this)
    val orbSize = dp(56f)
    mainRow.addView(orbView, LinearLayout.LayoutParams(orbSize, orbSize))

    // Active recording pill with Wave + Check + Cancel Cross (✕)
    expandedPillRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      visibility = View.GONE
      setPadding(dp(10f), dp(6f), dp(8f), dp(6f))
      elevation = dp(8f).toFloat()
    }

    pillWaveView = CadenceWaveStripView(this)
    expandedPillRow.addView(
      pillWaveView,
      LinearLayout.LayoutParams(dp(76f), dp(28f)).apply { marginEnd = dp(8f) },
    )

    confirmCheckBtn = TextView(this).apply {
      text = "✓"
      textSize = 14f
      gravity = Gravity.CENTER
      setOnClickListener {
        if (state == BubbleState.RECORDING) finishDictation()
      }
    }
    expandedPillRow.addView(
      confirmCheckBtn,
      LinearLayout.LayoutParams(dp(30f), dp(30f)).apply { marginEnd = dp(6f) },
    )

    cancelCrossBtn = TextView(this).apply {
      text = "✕"
      textSize = 13f
      gravity = Gravity.CENTER
      setOnClickListener {
        cancelDictation()
      }
    }
    expandedPillRow.addView(cancelCrossBtn, LinearLayout.LayoutParams(dp(30f), dp(30f)))

    mainRow.addView(
      expandedPillRow,
      LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
      ).apply { marginStart = dp(8f) },
    )

    col.addView(mainRow)

    // Quick settings card (shown on long-press in Tap mode)
    quickSettingsCard = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.GONE
      setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
      elevation = dp(10f).toFloat()
    }
    col.addView(
      quickSettingsCard,
      LinearLayout.LayoutParams(
        dp(228f),
        LinearLayout.LayoutParams.WRAP_CONTENT,
      ).apply { topMargin = dp(8f) },
    )

    rootContainer.addView(col)
    attachTouchHandler()
  }

  private fun attachTouchHandler() {
    var downRawX = 0f
    var downRawY = 0f
    var initialX = 0
    var initialY = 0
    var isDragging = false
    var holdDictating = false
    var longPressTriggered = false

    val longPressRunnable = Runnable {
      if (!isDragging && state == BubbleState.IDLE) {
        if (config.mode == "hold") {
          holdDictating = true
          vibrateLight()
          startDictation()
        } else {
          longPressTriggered = true
          vibrateLight()
          toggleQuickSettings(true)
        }
      }
    }

    orbView.setOnTouchListener { _, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          downRawX = event.rawX
          downRawY = event.rawY
          initialX = layoutParams.x
          initialY = layoutParams.y
          isDragging = false
          holdDictating = false
          longPressTriggered = false

          if (config.mode == "hold" && state == BubbleState.IDLE) {
            mainHandler.postDelayed(longPressRunnable, 160L)
          } else if (config.mode == "tap" && state == BubbleState.IDLE) {
            mainHandler.postDelayed(longPressRunnable, 520L)
          }
          true
        }

        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - downRawX
          val dy = event.rawY - downRawY
          if (!holdDictating && hypot(dx.toDouble(), dy.toDouble()) > dp(8f)) {
            isDragging = true
            mainHandler.removeCallbacks(longPressRunnable)
          }
          if (isDragging && overlayAttached) {
            layoutParams.x = (initialX + dx).toInt()
            layoutParams.y = (initialY + dy).toInt()
            try {
              windowManager.updateViewLayout(rootContainer, layoutParams)
            } catch (_: Exception) {
            }
          }
          true
        }

        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          mainHandler.removeCallbacks(longPressRunnable)

          if (holdDictating) {
            holdDictating = false
            finishDictation()
            return@setOnTouchListener true
          }

          if (longPressTriggered) {
            return@setOnTouchListener true
          }

          if (isDragging) {
            snapToNearestEdge()
            return@setOnTouchListener true
          }

          // Quick tap action
          if (showingQuickSettings) {
            toggleQuickSettings(false)
            return@setOnTouchListener true
          }

          if (config.mode == "tap") {
            when (state) {
              BubbleState.IDLE -> startDictation()
              BubbleState.RECORDING -> finishDictation()
              BubbleState.FINALIZING -> {}
            }
          } else {
            // Short tap in Hold mode opens quick settings so user can customize easily
            toggleQuickSettings(true)
          }
          true
        }

        else -> false
      }
    }
  }

  private fun snapToNearestEdge() {
    if (!overlayAttached) return
    val dm = resources.displayMetrics
    val margin = dp(14f)
    val orbW = dp(56f)
    val targetX = if (layoutParams.x + orbW / 2 < dm.widthPixels / 2) {
      margin
    } else {
      dm.widthPixels - orbW - margin
    }
    val minY = dp(48f)
    val maxY = dm.heightPixels - orbW - dp(84f)
    layoutParams.x = targetX
    layoutParams.y = max(minY, min(maxY, layoutParams.y))
    CadenceOverlayConfig.savePosition(this, layoutParams.x, layoutParams.y)
    try {
      windowManager.updateViewLayout(rootContainer, layoutParams)
    } catch (_: Exception) {
    }
  }

  private fun toggleQuickSettings(show: Boolean) {
    showingQuickSettings = show
    if (show) rebuildQuickSettingsCard()
    quickSettingsCard.visibility = if (show) View.VISIBLE else View.GONE
    refreshUiState()
  }

  private fun rebuildQuickSettingsCard() {
    quickSettingsCard.removeAllViews()
    val dark = config.isDark
    val bgColor = if (dark) Color.parseColor("#1A1916") else Color.WHITE
    val borderColor = if (dark) Color.parseColor("#33FFFFFF") else Color.parseColor("#E5E0D8")
    val textColor = if (dark) Color.parseColor("#EDE8DE") else Color.parseColor("#1F1E1B")
    val accentColor = if (dark) Color.parseColor("#D97757") else Color.parseColor("#C15F3D")

    quickSettingsCard.background = GradientDrawable().apply {
      setColor(bgColor)
      cornerRadius = dp(16f).toFloat()
      setStroke(dp(1f), borderColor)
    }

    val header = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    header.addView(
      TextView(this).apply {
        text = "Floating Ball Options"
        setTextColor(textColor)
        textSize = 12.5f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
      },
      LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
    )
    header.addView(
      TextView(this).apply {
        text = "✕"
        setTextColor(textColor)
        textSize = 13f
        setPadding(dp(6f), dp(2f), dp(2f), dp(2f))
        setOnClickListener { toggleQuickSettings(false) }
      },
    )
    quickSettingsCard.addView(header)

    fun addOptionBtn(label: String, active: Boolean, onClick: () -> Unit) {
      val btn = TextView(this).apply {
        text = if (active) "✓  $label" else label
        textSize = 11.5f
        setTextColor(if (active) Color.WHITE else textColor)
        setPadding(dp(10f), dp(7f), dp(10f), dp(7f))
        background = GradientDrawable().apply {
          setColor(if (active) accentColor else Color.TRANSPARENT)
          cornerRadius = dp(10f).toFloat()
          if (!active) setStroke(dp(1f), borderColor)
        }
        setOnClickListener { onClick() }
      }
      quickSettingsCard.addView(
        btn,
        LinearLayout.LayoutParams(
          LinearLayout.LayoutParams.MATCH_PARENT,
          LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(6f) },
      )
    }

    addOptionBtn("Tap to Dictate (with ✕)", config.mode == "tap") {
      CadenceOverlayConfig.updateModeAndVisibility(this, "tap", config.visibility)
      toggleQuickSettings(false)
    }
    addOptionBtn("Press & Hold to Speak", config.mode == "hold") {
      CadenceOverlayConfig.updateModeAndVisibility(this, "hold", config.visibility)
      toggleQuickSettings(false)
    }
    addOptionBtn("Show When Typing Only", config.visibility == "typing") {
      val nextVis = if (config.visibility == "typing") "always" else "typing"
      CadenceOverlayConfig.updateModeAndVisibility(this, config.mode, nextVis)
      toggleQuickSettings(false)
    }
    addOptionBtn("Open Full Settings →", false) {
      toggleQuickSettings(false)
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("cadence://settings/floating-bubble")).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        startActivity(intent)
      } catch (_: Exception) {
        packageManager.getLaunchIntentForPackage(packageName)?.let {
          it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          startActivity(it)
        }
      }
    }
  }

  private fun refreshUiState() {
    config = CadenceOverlayConfig.loadSnapshot()
    val shouldAttach = config.enabled && (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this))
    if (!shouldAttach) {
      if (overlayAttached) {
        try {
          windowManager.removeView(rootContainer)
        } catch (_: Exception) {
        }
        overlayAttached = false
      }
      return
    }

    val isTyping = CadenceAccessibilityService.isTypingContextActive
    val accessibilityOn = CadenceAccessibilityService.instance != null
    val visibleByTrigger =
      state != BubbleState.IDLE ||
        showingQuickSettings ||
        config.visibility == "always" ||
        (accessibilityOn && isTyping)

    val shouldShow = !CadenceOverlayConfig.inAppForeground && visibleByTrigger

    if (!overlayAttached) {
      try {
        windowManager.addView(rootContainer, layoutParams)
        overlayAttached = true
      } catch (_: Exception) {
        return
      }
    }

    rootContainer.visibility = if (shouldShow) View.VISIBLE else View.GONE

    // Update theme colors on views
    val dark = config.isDark
    val surface = if (dark) Color.parseColor("#1A1916") else Color.WHITE
    val ring = if (dark) Color.parseColor("#30EDE8DE") else Color.parseColor("#221F1E1B")
    val accent = if (dark) Color.parseColor("#D97757") else Color.parseColor("#C15F3D")
    val fg = if (dark) Color.parseColor("#EDE8DE") else Color.parseColor("#1F1E1B")

    orbView.applyTheme(dark = dark, state = state, accent = accent, fg = fg, bg = surface, ring = ring)
    pillWaveView.accentColor = accent

    expandedPillRow.visibility = if (state == BubbleState.RECORDING) View.VISIBLE else View.GONE
    expandedPillRow.background = GradientDrawable().apply {
      setColor(surface)
      cornerRadius = dp(99f).toFloat()
      setStroke(dp(1.5f), accent)
    }

    confirmCheckBtn.visibility = if (config.mode == "tap") View.VISIBLE else View.GONE
    confirmCheckBtn.background = GradientDrawable().apply {
      setColor(accent)
      shape = GradientDrawable.OVAL
    }
    confirmCheckBtn.setTextColor(Color.WHITE)

    cancelCrossBtn.background = GradientDrawable().apply {
      setColor(if (dark) Color.parseColor("#2E2C27") else Color.parseColor("#EFECE5"))
      shape = GradientDrawable.OVAL
    }
    cancelCrossBtn.setTextColor(fg)

    toastBadge.background = GradientDrawable().apply {
      setColor(surface)
      cornerRadius = dp(99f).toFloat()
      setStroke(dp(1f), ring)
    }
    toastBadge.setTextColor(accent)
  }

  private fun startDictation() {
    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      showToast("Open Cadence to grant Mic permission")
      return
    }
    if (config.voiceApiKey.isBlank()) {
      showToast("Add API key in Cadence Settings")
      return
    }
    val outFile = File(cacheDir, "overlay_${System.currentTimeMillis()}.m4a")
    try {
      val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        MediaRecorder(this)
      } else {
        @Suppress("DEPRECATION")
        MediaRecorder()
      }
      recorder = mr
      recordingFile = outFile
      mr.setAudioSource(MediaRecorder.AudioSource.MIC)
      mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      mr.setAudioEncodingBitRate(96_000)
      mr.setAudioSamplingRate(44_100)
      mr.setOutputFile(outFile.absolutePath)
      mr.prepare()
      mr.start()

      recordingStartedAt = System.currentTimeMillis()
      state = BubbleState.RECORDING
      currentAmp = 0.25f
      vibrateLight()
      refreshUiState()
      mainHandler.post(waveLoopRunnable)
    } catch (e: Exception) {
      android.util.Log.e("CadenceOverlay", "Recorder start failed", e)
      stopHardwareRecorder(discard = true)
      showToast("Mic unavailable")
    }
  }

  private fun cancelDictation() {
    stopHardwareRecorder(discard = true)
    state = BubbleState.IDLE
    vibrateLight()
    refreshUiState()
    showToast("Dictation cancelled")
  }

  private fun finishDictation() {
    val file = recordingFile
    val elapsed = max(0L, System.currentTimeMillis() - recordingStartedAt)
    stopHardwareRecorder(discard = false)

    if (file == null || elapsed < 260L) {
      file?.delete()
      state = BubbleState.IDLE
      refreshUiState()
      return
    }

    state = BubbleState.FINALIZING
    refreshUiState()
    val snap = config

    worker.execute {
      try {
        val text = CadenceDictationEngine.processAudioFile(file, snap)
        file.delete()
        mainHandler.post {
          if (runningInstance !== this) return@post
          state = BubbleState.IDLE
          if (text.isNotBlank()) {
            val inserted = CadenceAccessibilityService.insertTextIntoFocusedField(this, text)
            CadenceOverlayConfig.appendPendingHistory(this, text, elapsed)
            showToast(if (inserted) "✓ Inserted" else "✓ Copied")
          }
          refreshUiState()
        }
      } catch (e: Exception) {
        file.delete()
        mainHandler.post {
          state = BubbleState.IDLE
          showToast(e.message?.take(38) ?: "Transcription failed")
          refreshUiState()
        }
      }
    }
  }

  private fun stopHardwareRecorder(discard: Boolean) {
    mainHandler.removeCallbacks(waveLoopRunnable)
    val mr = recorder
    recorder = null
    if (mr != null) {
      try {
        mr.stop()
      } catch (_: Exception) {
      }
      try {
        mr.release()
      } catch (_: Exception) {
      }
    }
    if (discard) {
      recordingFile?.delete()
      recordingFile = null
    }
  }

  private fun showToast(msg: String) {
    toastBadge.text = msg
    toastBadge.visibility = View.VISIBLE
    mainHandler.postDelayed({
      toastBadge.visibility = View.GONE
    }, 2400L)
  }

  private fun vibrateLight() {
    try {
      @Suppress("DEPRECATION")
      val vib = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vib.vibrate(VibrationEffect.createOneShot(20L, VibrationEffect.DEFAULT_AMPLITUDE))
      } else {
        @Suppress("DEPRECATION")
        vib.vibrate(20L)
      }
    } catch (_: Exception) {
    }
  }

  private inner class CadenceOrbCanvasView(context: Context) : View(context) {
    var waveAmp = 0.25f
    private var bubbleState = BubbleState.IDLE
    private var bgColor = Color.parseColor("#1A1916")
    private var borderColor = Color.parseColor("#33EDE8DE")
    private var accentColor = Color.parseColor("#D97757")
    private var markColor = Color.parseColor("#EDE8DE")

    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val markPaint = Paint(Paint.ANTI_ALIAS_FLAG)

    fun applyTheme(dark: Boolean, state: BubbleState, accent: Int, fg: Int, bg: Int, ring: Int) {
      bubbleState = state
      bgColor = bg
      borderColor = if (state == BubbleState.IDLE) ring else accent
      accentColor = accent
      markColor = if (state == BubbleState.FINALIZING) accent else fg
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      val w = width.toFloat()
      val h = height.toFloat()
      val r = min(w, h) / 2f - dp(2f)

      bgPaint.color = bgColor
      canvas.drawCircle(w / 2f, h / 2f, r, bgPaint)

      borderPaint.color = borderColor
      borderPaint.strokeWidth = dp(if (bubbleState == BubbleState.IDLE) 1.5f else 2f).toFloat()
      canvas.drawCircle(w / 2f, h / 2f, r, borderPaint)

      if (bubbleState == BubbleState.RECORDING) {
        drawWaveLobes(canvas, w, h, waveAmp, accentColor)
        return
      }

      if (bubbleState == BubbleState.FINALIZING) {
        markPaint.color = accentColor
        val t = (System.currentTimeMillis() % 1000L) / 1000.0 * 2.0 * PI
        for (i in -1..1) {
          val offset = (sin(t + i * 0.9) * dp(3f)).toFloat()
          canvas.drawCircle(w / 2f + i * dp(7f), h / 2f + offset, dp(2.4f).toFloat(), markPaint)
        }
        postInvalidateDelayed(40L)
        return
      }

      // Draw crisp Cadence equalizer C mark scaled inside the orb
      drawCadenceMark(canvas, w, h, markColor)
    }

    private fun drawCadenceMark(canvas: Canvas, w: Float, h: Float, color: Int) {
      markPaint.color = color
      val drawSize = min(w, h) * 0.48f
      val left = (w - drawSize) / 2f
      val top = (h - drawSize) / 2f
      val s = drawSize / 100f
      val mtx = Matrix().apply {
        setScale(s, s)
        postTranslate(left, top)
      }

      val p = Path().apply {
        moveTo(8.75f, 51.32f)
        cubicTo(8.75f, 27.56f, 25.25f, 2.48f, 60.89f, 2.48f)
        cubicTo(75.41f, 2.48f, 87.29f, 10.40f, 87.29f, 20.30f)
        cubicTo(87.29f, 30.20f, 72.77f, 31.52f, 62.21f, 22.28f)
        cubicTo(45.05f, 7.76f, 22.61f, 23.60f, 16.01f, 44.72f)
        cubicTo(13.37f, 50.00f, 8.75f, 52.64f, 8.75f, 51.32f)
        close()

        moveTo(12.05f, 55.28f)
        cubicTo(15.35f, 51.32f, 20.63f, 52.64f, 22.61f, 57.92f)
        cubicTo(27.89f, 71.12f, 43.73f, 86.96f, 62.21f, 86.96f)
        cubicTo(78.05f, 86.96f, 91.25f, 77.72f, 91.25f, 69.80f)
        cubicTo(91.25f, 61.88f, 75.41f, 63.20f, 66.17f, 75.08f)
        cubicTo(49.01f, 90.92f, 26.57f, 77.72f, 17.33f, 65.84f)
        cubicTo(12.05f, 59.24f, 9.41f, 57.92f, 12.05f, 55.28f)
        close()
      }
      p.transform(mtx)
      canvas.drawPath(p, markPaint)

      val bars = listOf(
        floatArrayOf(35.81f, 45.38f, 3.43f, 9.24f, 1.72f),
        floatArrayOf(42.41f, 41.42f, 3.70f, 17.16f, 1.85f),
        floatArrayOf(49.67f, 36.14f, 3.96f, 27.72f, 1.98f),
        floatArrayOf(57.59f, 30.20f, 4.49f, 39.60f, 2.24f),
        floatArrayOf(66.17f, 36.80f, 3.96f, 26.40f, 1.98f),
        floatArrayOf(73.43f, 41.42f, 3.70f, 17.16f, 1.85f),
        floatArrayOf(80.03f, 45.38f, 3.43f, 9.24f, 1.72f),
      )
      for (b in bars) {
        canvas.drawRoundRect(
          RectF(left + b[0] * s, top + b[1] * s, left + (b[0] + b[2]) * s, top + (b[1] + b[3]) * s),
          b[4] * s,
          b[4] * s,
          markPaint,
        )
      }
      canvas.drawCircle(left + 30.53f * s, top + 50f * s, 1.72f * s, markPaint)
      canvas.drawCircle(left + 87.29f * s, top + 50f * s, 1.72f * s, markPaint)
    }
  }

  private inner class CadenceWaveStripView(context: Context) : View(context) {
    var waveAmp = 0.25f
    var accentColor = Color.parseColor("#D97757")

    override fun onDraw(canvas: Canvas) {
      drawWaveLobes(canvas, width.toFloat(), height.toFloat(), waveAmp, accentColor)
    }
  }

  private fun drawWaveLobes(canvas: Canvas, w: Float, h: Float, amp: Float, color: Int) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color }
    val t = System.currentTimeMillis() / 1000.0
    val pCenter = 0.95 + 0.12 * sin(t * 4.2)
    val pMidL = 0.72 + 0.15 * sin(t * 3.6 + 1.2)
    val pMidR = 0.72 + 0.15 * cos(t * 3.9 + 0.7)
    val pOutL = 0.42 + 0.10 * sin(t * 5.1 + 2.1)
    val pOutR = 0.42 + 0.10 * cos(t * 4.7 + 1.8)

    val path = Path()
    val yMid = h / 2f
    val n = 48
    val xs = FloatArray(n + 1)
    val ys = FloatArray(n + 1)
    for (i in 0..n) {
      val tt = i.toDouble() / n
      xs[i] = (tt * w).toFloat()
      val gCenter = exp(-((tt - 0.5) / 0.095).pow(2)) * pCenter
      val gMidL = exp(-((tt - 0.33) / 0.075).pow(2)) * pMidL
      val gMidR = exp(-((tt - 0.67) / 0.075).pow(2)) * pMidR
      val gOutL = exp(-((tt - 0.18) / 0.055).pow(2)) * pOutL
      val gOutR = exp(-((tt - 0.82) / 0.055).pow(2)) * pOutR
      val combined = max(0.08 * sin(PI * tt), gCenter + gMidL + gMidR + gOutL + gOutR)
      val taper = sin(PI * tt).pow(1.2)
      ys[i] = max(0.8f, (h * 0.36 * amp * combined * taper).toFloat())
    }
    path.moveTo(xs[0], yMid - ys[0])
    for (i in 1..n) path.lineTo(xs[i], yMid - ys[i])
    for (i in n downTo 0) path.lineTo(xs[i], yMid + ys[i])
    path.close()
    canvas.drawPath(path, paint)
  }
}
