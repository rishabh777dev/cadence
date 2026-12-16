package com.cadencevoice.overlay

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CadenceOverlayModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CadenceOverlay")

    OnCreate {
      appContext.reactContext?.let { CadenceOverlayConfig.saveConfigJson(it, null) }
    }

    Function("clearSession") {
      val ctx = appContext.reactContext ?: return@Function false
      CadenceOverlayConfig.saveConfigJson(ctx, null)
      CadenceFloatingOverlayService.stop(ctx)
      true
    }

    OnActivityEntersForeground {
      CadenceOverlayConfig.inAppForeground = true
      appContext.reactContext?.let {
        CadenceFloatingOverlayService.notifyContextChanged(it)
      }
    }

    OnActivityEntersBackground {
      CadenceOverlayConfig.inAppForeground = false
      appContext.reactContext?.let {
        CadenceFloatingOverlayService.notifyContextChanged(it)
      }
    }

    Function("hasOverlayPermission") {
      val ctx = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@Function true
      Settings.canDrawOverlays(ctx)
    }

    Function("requestOverlayPermission") {
      val ctx = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@Function true
      if (Settings.canDrawOverlays(ctx)) return@Function true
      val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:${ctx.packageName}"),
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    Function("isAccessibilityEnabled") {
      val ctx = appContext.reactContext ?: return@Function false
      if (CadenceAccessibilityService.instance != null) return@Function true
      val enabledServices = Settings.Secure.getString(
        ctx.contentResolver,
        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
      ) ?: return@Function false
      val expected = "${ctx.packageName}/${CadenceAccessibilityService::class.java.name}"
      val shortExpected = "${ctx.packageName}/.CadenceAccessibilityService"
      enabledServices.contains(expected) || enabledServices.contains(shortExpected)
    }

    Function("openAccessibilitySettings") {
      val ctx = appContext.reactContext ?: return@Function false
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    Function("syncConfig") { configJson: String ->
      val ctx = appContext.reactContext ?: return@Function false
      CadenceOverlayConfig.saveConfigJson(ctx, configJson)
      val snap = CadenceOverlayConfig.loadSnapshot()
      if (snap.enabled && (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx))) {
        CadenceFloatingOverlayService.startOrRefresh(ctx)
      } else {
        CadenceFloatingOverlayService.stop(ctx)
      }
      true
    }

    Function("startOverlay") {
      val ctx = appContext.reactContext ?: return@Function false
      CadenceFloatingOverlayService.startOrRefresh(ctx)
      true
    }

    Function("stopOverlay") {
      val ctx = appContext.reactContext ?: return@Function false
      CadenceFloatingOverlayService.stop(ctx)
      true
    }

    Function("drainPendingHistory") {
      val ctx = appContext.reactContext ?: return@Function "[]"
      CadenceOverlayConfig.drainPendingHistory(ctx)
    }
  }
}
