package com.cadencevoice.overlay

import android.accessibilityservice.AccessibilityService
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo

class CadenceAccessibilityService : AccessibilityService() {

  companion object {
    @Volatile
    var instance: CadenceAccessibilityService? = null

    @Volatile
    var isTypingContextActive: Boolean = false

    @Volatile
    var activePackageName: String? = null

    fun insertTextIntoFocusedField(context: Context, text: String): Boolean {
      val clean = text.trim()
      if (clean.isEmpty()) return false

      // Copy to system clipboard first (enables cursor-exact ACTION_PASTE and user backup)
      val clipboard =
        context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
      clipboard?.setPrimaryClip(ClipData.newPlainText("Cadence Dictation", clean))

      val service = instance ?: return false
      val target = service.findFocusedEditableNode() ?: return false

      try {
        val pasted = target.performAction(AccessibilityNodeInfo.ACTION_PASTE)
        if (pasted) return true

        val existing = target.text?.toString() ?: ""
        val merged = when {
          existing.isEmpty() -> clean
          existing.last().isWhitespace() -> "$existing$clean"
          else -> "$existing $clean"
        }
        val args = Bundle().apply {
          putCharSequence(
            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
            merged,
          )
        }
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
      } finally {
        try {
          @Suppress("DEPRECATION")
          target.recycle()
        } catch (_: Exception) {
        }
      }
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
    evaluateTypingContext()
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null) return
    if (event.packageName != null) {
      activePackageName = event.packageName.toString()
    }
    evaluateTypingContext()
  }

  override fun onInterrupt() {
    // Keep service alive until disabled by user
  }

  override fun onDestroy() {
    super.onDestroy()
    if (instance === this) {
      instance = null
    }
    isTypingContextActive = false
    CadenceFloatingOverlayService.notifyContextChanged(applicationContext)
  }

  private fun evaluateTypingContext() {
    val keyboardVisible = try {
      windows?.any { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD } == true
    } catch (_: Exception) {
      false
    }

    val focusedEditable = findFocusedEditableNode()
    val hasEditable = focusedEditable != null
    if (focusedEditable != null) {
      try {
        @Suppress("DEPRECATION")
        focusedEditable.recycle()
      } catch (_: Exception) {
      }
    }

    val active = keyboardVisible || hasEditable
    if (isTypingContextActive != active) {
      isTypingContextActive = active
      CadenceFloatingOverlayService.notifyContextChanged(applicationContext)
    }
  }

  private fun findFocusedEditableNode(): AccessibilityNodeInfo? {
    val direct = try {
      rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
    } catch (_: Exception) {
      null
    }
    if (direct != null && direct.isEditable) {
      return direct
    }
    if (direct != null) {
      try {
        @Suppress("DEPRECATION")
        direct.recycle()
      } catch (_: Exception) {
      }
    }

    try {
      val winList = windows ?: return null
      for (win in winList) {
        if (win.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
        val root = win.root ?: continue
        val focus = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (focus != null && focus.isEditable) {
          return focus
        }
        if (focus != null) {
          try {
            @Suppress("DEPRECATION")
            focus.recycle()
          } catch (_: Exception) {
          }
        }
      }
    } catch (_: Exception) {
    }
    return null
  }
}
