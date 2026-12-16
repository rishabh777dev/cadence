import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export interface OverlayConfigPayload {
  enabled: boolean;
  mode: "tap" | "hold";
  visibility: "typing" | "always";
  provider: "groq" | "openai" | "deepgram";
  voiceModel: string;
  voiceApiKey: string;
  cleanupEnabled: boolean;
  cleanupProvider: string;
  cleanupModel: string;
  cleanupApiKey: string;
  customServerUrl: string;
  intensity: string;
  customPrompt: string;
  language: string;
  personalTone: string;
  workTone: string;
  emailTone: string;
  overallTone: string;
  vocabulary: string[];
  dictionary: Array<{ key: string; value: string }>;
  isDark: boolean;
}

export interface PendingOverlayHistoryItem {
  text: string;
  durationMs: number;
  createdAt: number;
}

interface NativeOverlayModule {
  hasOverlayPermission(): boolean;
  requestOverlayPermission(): boolean;
  isAccessibilityEnabled(): boolean;
  openAccessibilitySettings(): boolean;
  syncConfig(configJson: string): boolean;
  startOverlay(): boolean;
  stopOverlay(): boolean;
  clearSession(): boolean;
  drainPendingHistory(): string;
}

function getNative(): NativeOverlayModule | null {
  if (Platform.OS !== "android") return null;
  try {
    return requireOptionalNativeModule<NativeOverlayModule>("CadenceOverlay");
  } catch {
    return null;
  }
}

export function isOverlayNativeAvailable(): boolean {
  return getNative() !== null;
}

export function hasOverlayPermission(): boolean {
  return getNative()?.hasOverlayPermission() ?? false;
}

export function requestOverlayPermission(): boolean {
  return getNative()?.requestOverlayPermission() ?? false;
}

export function isAccessibilityEnabled(): boolean {
  return getNative()?.isAccessibilityEnabled() ?? false;
}

export function openAccessibilitySettings(): boolean {
  return getNative()?.openAccessibilitySettings() ?? false;
}

export function syncOverlayConfig(payload: OverlayConfigPayload): boolean {
  return getNative()?.syncConfig(JSON.stringify(payload)) ?? false;
}

export function startOverlayService(): boolean {
  return getNative()?.startOverlay() ?? false;
}

export function stopOverlayService(): boolean {
  return getNative()?.stopOverlay() ?? false;
}

export function drainPendingOverlayHistory(): PendingOverlayHistoryItem[] {
  const raw = getNative()?.drainPendingHistory();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOverlayHistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function clearOverlaySession(): void {
  getNative()?.clearSession();
}
