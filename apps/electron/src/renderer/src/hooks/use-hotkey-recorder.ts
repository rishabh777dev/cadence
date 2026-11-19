import { IS_MAC } from "@renderer/lib/platform";
import { useCallback, useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------------------
// Platform detection
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Key symbol maps
// ---------------------------------------------------------------------------

const MAC_MOD_SYMBOLS: Record<string, string> = {
  Control: "\u2303",
  Command: "\u2318",
  Alt: "\u2325",
  Shift: "\u21E7",
  Fn: "\uD83C\uDF10",
};

const OTHER_MOD_LABELS: Record<string, string> = {
  Control: "Ctrl",
  Command: "Win",
  Alt: "Alt",
  Shift: "Shift",
  Super: "Win",
  Fn: "Fn",
};

const KEY_SYMBOLS: Record<string, string> = {
  Space: "\u2423",
  Return: "\u21A9",
  Backspace: "\u232B",
  Delete: "\u2326",
  Escape: "\u238B",
  Tab: "\u21E5",
  Up: "\u2191",
  Down: "\u2193",
  Left: "\u2190",
  Right: "\u2192",
  Fn: "\uD83C\uDF10",
  MouseButton4: "Mouse 4",
  MouseButton5: "Mouse 5",
  RightAlt: "Right Alt",
  RightOption: "Right Alt",
  RightControl: "Right Ctrl",
  RightShift: "Right Shift",
  RightSuper: IS_MAC ? "Right Cmd" : "Right Win",
  RightCommand: "Right Cmd",
  CapsLock: "Caps Lock",
  NumLock: "Num Lock",
  ScrollLock: "Scroll Lock",
  PrintScreen: "Print Screen",
  Pause: "Pause",
  Insert: "Insert",
  Backquote: "`",
  "`": "`",
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HotkeyCombo {
  modifiers: string[];
  key: string | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MODIFIER_ORDER = ["Control", "Command", "Alt", "Shift", "Super", "Fn"];
const MODIFIER_ALIASES: Record<string, string> = {
  CommandOrControl: IS_MAC ? "Command" : "Control",
  CmdOrCtrl: IS_MAC ? "Command" : "Control",
  Ctrl: "Control",
  Option: "Alt",
  Win: "Super",
  Meta: IS_MAC ? "Command" : "Super",
  Cmd: "Command",
};

export const SOLO_ALLOWED_KEYS = new Set([
  "Fn",
  "RightAlt",
  "RightOption",
  "RightControl",
  "RightShift",
  "RightCommand",
  "RightSuper",
  "RightWin",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Pause",
  "PrintScreen",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Tab",
  "Space",
  "Escape",
  "`",
  "Backquote",
  "MouseButton4",
  "MouseButton5",
]);

/** Fallback capture inside Settings when native global recording is unavailable. */
const USE_DOM_CAPTURE = true;

const DOM_MODIFIER_KEYS = new Set([
  "Control",
  "Meta",
  "Alt",
  "Shift",
  "Command",
  "Option",
]);

function isRightModifierCode(code: string): boolean {
  return (
    code === "AltRight" ||
    code === "ControlRight" ||
    code === "ShiftRight" ||
    code === "MetaRight" ||
    code === "OSRight"
  );
}

function modifiersFromEvent(e: KeyboardEvent): string[] {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Control");
  if (e.metaKey) mods.push(IS_MAC ? "Command" : "Super");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  return MODIFIER_ORDER.filter((m) => mods.includes(m));
}

function domKeyFromEvent(e: KeyboardEvent): string | null {
  const code = e.code;
  if (code === "AltRight") return "RightAlt";
  if (code === "ControlRight") return "RightControl";
  if (code === "ShiftRight") return "RightShift";
  if (code === "MetaRight" || code === "OSRight") return "RightSuper";

  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code === "Space") return "Space";
  if (code === "Backspace") return "Backspace";
  if (code === "Delete") return "Delete";
  if (code === "Escape") return "Escape";
  if (code === "Tab") return "Tab";
  if (code === "Enter") return "Return";
  if (code.startsWith("Arrow")) return code.slice(5);
  if (code.startsWith("F") && /^F\d+$/.test(code)) return code;
  if (code === "Backquote") return "`";
  if (code === "Minus") return "-";
  if (code === "Equal") return "=";
  if (code === "BracketLeft") return "[";
  if (code === "BracketRight") return "]";
  if (code === "Backslash") return "\\";
  if (code === "Semicolon") return ";";
  if (code === "Quote") return "'";
  if (code === "Comma") return ",";
  if (code === "Period") return ".";
  if (code === "Slash") return "/";
  if (code === "CapsLock") return "CapsLock";
  if (code === "NumLock") return "NumLock";
  if (code === "ScrollLock") return "ScrollLock";
  if (code === "Pause") return "Pause";
  if (code === "Insert") return "Insert";
  if (code === "Home") return "Home";
  if (code === "End") return "End";
  if (code === "PageUp") return "PageUp";
  if (code === "PageDown") return "PageDown";
  if (code === "PrintScreen") return "PrintScreen";
  if (code.startsWith("Numpad") && code.length > 6) {
    const num = code.slice(6);
    if (/^\d+$/.test(num)) return num;
  }
  if (e.key.length === 1 && e.key !== " ") return e.key.toUpperCase();
  if (e.key === " ") return "Space";
  return e.key.length === 1 ? e.key : null;
}

function isDomModifierKey(e: KeyboardEvent): boolean {
  if (isRightModifierCode(e.code)) return false;
  return DOM_MODIFIER_KEYS.has(e.key) || e.key === "Option";
}

function orderModifiers(modifiers: string[]): string[] {
  const unique = new Set(modifiers);
  return MODIFIER_ORDER.filter((modifier) => unique.has(modifier));
}

function normalizeCapturedCombo(
  current: HotkeyCombo,
  captured: HotkeyCombo,
): HotkeyCombo {
  return {
    modifiers: orderModifiers(
      captured.modifiers.length > 0 ? captured.modifiers : current.modifiers,
    ),
    key: captured.key ?? current.key,
  };
}

function isModifierName(part: string): boolean {
  return MODIFIER_ORDER.includes(part) || part in MODIFIER_ALIASES;
}

function modifierName(part: string): string | null {
  if (MODIFIER_ORDER.includes(part)) return part;
  return MODIFIER_ALIASES[part] ?? null;
}

const BLOCKED_SHORTCUTS = new Set([
  "Control+C",
  "Command+C",
  "Ctrl+C",
  "Control+V",
  "Command+V",
  "Ctrl+V",
  "Control+X",
  "Command+X",
  "Ctrl+X",
  "Control+Z",
  "Command+Z",
  "Ctrl+Z",
  "Control+A",
  "Command+A",
  "Ctrl+A",
]);

export function comboToAccelerator(combo: HotkeyCombo): string | null {
  if (!isValidHotkeyCombo(combo)) return null;
  return combo.key
    ? combo.modifiers.length > 0
      ? [...combo.modifiers, combo.key].join("+")
      : combo.key
    : combo.modifiers.join("+");
}

export function isValidHotkeyCombo(combo: HotkeyCombo | null): boolean {
  if (!combo) return false;

  // Fn on macOS (can appear as a single modifier)
  if (
    !combo.key &&
    combo.modifiers.length === 1 &&
    combo.modifiers[0] === "Fn"
  ) {
    return IS_MAC;
  }

  // Dedicated single keys (e.g. F8, RightAlt, `, CapsLock, MouseButton4)
  if (combo.key && combo.modifiers.length === 0) {
    if (/^F\d+$/i.test(combo.key)) return true;
    if (SOLO_ALLOWED_KEYS.has(combo.key)) {
      if (combo.key === "Fn" && !IS_MAC) return false;
      return true;
    }
    return false;
  }

  // Multi-modifier chords (e.g. Ctrl + Alt, Ctrl + Shift, Command + Option)
  if (!combo.key && combo.modifiers.length >= 2) return true;

  // Bare single generic modifier is NOT valid alone
  if (!combo.key && combo.modifiers.length <= 1) return false;

  // Modifier(s) + key
  if (combo.key && combo.modifiers.length > 0) {
    const accel = [...combo.modifiers, combo.key].join("+");
    if (BLOCKED_SHORTCUTS.has(accel)) return false;
    return true;
  }

  return false;
}

export function needsModifierOrMouseButton(combo: HotkeyCombo | null): boolean {
  return !!combo && !isValidHotkeyCombo(combo);
}

export function acceleratorToCombo(accel: string): HotkeyCombo {
  const parts = accel.split("+").map((p) => p.trim());
  const key = parts.every(isModifierName) ? null : parts[parts.length - 1];
  const modifiers: string[] = [];
  const modifierParts = key ? parts.slice(0, -1) : parts;

  for (const p of modifierParts) {
    const modifier = modifierName(p);
    if (modifier) modifiers.push(modifier);
  }

  return {
    modifiers: MODIFIER_ORDER.filter((m) => modifiers.includes(m)),
    key,
  };
}

export function keyDisplayLabel(key: string): string {
  if (IS_MAC && MAC_MOD_SYMBOLS[key]) return MAC_MOD_SYMBOLS[key];
  if (!IS_MAC && OTHER_MOD_LABELS[key]) return OTHER_MOD_LABELS[key];
  if (KEY_SYMBOLS[key]) return KEY_SYMBOLS[key];
  return key;
}

export function comboDisplayKeys(combo: HotkeyCombo): string[] {
  const keys = combo.modifiers.map(keyDisplayLabel);
  if (combo.key) keys.push(keyDisplayLabel(combo.key));
  return keys;
}

export function formatAcceleratorKeys(accel: string): string[] {
  return comboDisplayKeys(acceleratorToCombo(accel));
}

export function formatAccelerator(accel: string): string {
  return formatAcceleratorKeys(accel).join(" ");
}

// ---------------------------------------------------------------------------
// Hook -- uses main process IPC for recording (captures fn/globe key)
// ---------------------------------------------------------------------------

type RecorderState = "idle" | "recording";
const EMPTY_COMBO: HotkeyCombo = { modifiers: [], key: null };

interface UseHotkeyRecorderReturn {
  state: RecorderState;
  liveModifiers: string[];
  capturedCombo: HotkeyCombo | null;
  canSaveRecording: boolean;
  needsModifierOrMouseButton: boolean;
  invalidReleaseNotice: boolean;
  startRecording: () => void;
  cancelRecording: () => void;
}

export function useHotkeyRecorder(
  onRecord: (accelerator: string) => void,
  options?: { target?: "dictation" | "magic-edit" | "custom" },
): UseHotkeyRecorderReturn {
  const [state, setState] = useState<RecorderState>("idle");
  const [draftCombo, setDraftCombo] = useState<HotkeyCombo>(EMPTY_COMBO);
  const [invalidReleaseNotice, setInvalidReleaseNotice] = useState(false);
  const onRecordRef = useRef(onRecord);
  onRecordRef.current = onRecord;
  const recordingActiveRef = useRef(false);
  const draftComboRef = useRef<HotkeyCombo>(EMPTY_COMBO);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateDraftCombo = useCallback(
    (updater: (combo: HotkeyCombo) => HotkeyCombo) => {
      const next = updater(draftComboRef.current);
      draftComboRef.current = next;
      setDraftCombo(next);
    },
    [],
  );

  const clearWarningTimer = useCallback(() => {
    if (warningTimerRef.current) {
      clearTimeout(warningTimerRef.current);
      warningTimerRef.current = null;
    }
  }, []);

  const showInvalidReleaseNotice = useCallback(() => {
    clearWarningTimer();
    setInvalidReleaseNotice(true);
    warningTimerRef.current = setTimeout(() => {
      setInvalidReleaseNotice(false);
      warningTimerRef.current = null;
    }, 1800);
  }, [clearWarningTimer]);

  const startRecording = useCallback(() => {
    recordingActiveRef.current = true;
    setState("recording");
    draftComboRef.current = EMPTY_COMBO;
    setDraftCombo(EMPTY_COMBO);
    setInvalidReleaseNotice(false);
    window.api?.startHotkeyRecording();
  }, []);

  const cancelRecording = useCallback(() => {
    clearWarningTimer();
    recordingActiveRef.current = false;
    setState("idle");
    draftComboRef.current = EMPTY_COMBO;
    setDraftCombo(EMPTY_COMBO);
    setInvalidReleaseNotice(false);
    window.api?.stopHotkeyRecording();
  }, [clearWarningTimer]);

  const completeRecording = useCallback(() => {
    const accel = comboToAccelerator(draftComboRef.current);
    if (!accel) {
      // If the released combination is not valid alone (e.g. single generic modifier),
      // show helpful feedback but DO NOT abort recording mode!
      if (
        draftComboRef.current.key ||
        draftComboRef.current.modifiers.length > 0
      ) {
        showInvalidReleaseNotice();
      }
      return;
    }

    clearWarningTimer();
    if (accel) {
      onRecordRef.current(accel);
    }
    if (options?.target && options.target !== "dictation") {
      window.api?.stopHotkeyRecording();
    } else {
      // Re-register the main dictation listener with the new accelerator (single IPC)
      window.api?.stopHotkeyRecording(accel);
    }
    recordingActiveRef.current = false;
    setState("idle");
    draftComboRef.current = EMPTY_COMBO;
    setDraftCombo(EMPTY_COMBO);
    setInvalidReleaseNotice(false);
  }, [clearWarningTimer, showInvalidReleaseNotice, options?.target]);

  const hasDraftCombo = useCallback(() => {
    return (
      draftComboRef.current.key !== null ||
      draftComboRef.current.modifiers.length > 0
    );
  }, []);

  // Global capture: native listener (all platforms) + DOM on macOS for Alt+Space etc.
  useEffect(() => {
    if (state !== "recording" || !window.api) return;

    const removeModifiers = window.api.onHotkeyRecordModifiers((modifiers) => {
      updateDraftCombo((combo) => ({
        ...combo,
        modifiers: orderModifiers(modifiers),
      }));
    });

    const removeCaptured = window.api.onHotkeyRecordCaptured((combo) => {
      updateDraftCombo((current) => normalizeCapturedCombo(current, combo));
    });

    const removeReleased = window.api.onHotkeyRecordReleased(() => {
      if (!hasDraftCombo()) return;
      completeRecording();
    });

    const removeCancel = window.api.onHotkeyRecordCancel(() => {
      recordingActiveRef.current = false;
      setState("idle");
      draftComboRef.current = EMPTY_COMBO;
      setDraftCombo(EMPTY_COMBO);
      setInvalidReleaseNotice(false);
    });

    return () => {
      removeModifiers();
      removeCaptured();
      removeReleased();
      removeCancel();
    };
  }, [state, completeRecording, hasDraftCombo, updateDraftCombo]);

  useEffect(() => {
    if (state !== "recording" || !USE_DOM_CAPTURE) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        cancelRecording();
        return;
      }

      const modifiers = modifiersFromEvent(e);

      if (isDomModifierKey(e)) {
        updateDraftCombo((combo) => ({
          ...combo,
          modifiers: modifiers.length > 0 ? modifiers : combo.modifiers,
        }));
        return;
      }

      const key = domKeyFromEvent(e);
      if (!key) return;

      updateDraftCombo(() => ({
        modifiers,
        key,
      }));
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") return;
      if (!hasDraftCombo()) return;
      completeRecording();
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
    };
  }, [
    state,
    cancelRecording,
    completeRecording,
    hasDraftCombo,
    updateDraftCombo,
  ]);

  // Stop main process recording only if we started it (avoids re-registering hotkey on every settings navigation)
  useEffect(() => {
    return () => {
      clearWarningTimer();
      if (recordingActiveRef.current) {
        recordingActiveRef.current = false;
        window.api?.stopHotkeyRecording();
      }
    };
  }, [clearWarningTimer]);

  return {
    state,
    liveModifiers: draftCombo.modifiers,
    capturedCombo:
      draftCombo.modifiers.length > 0 || draftCombo.key ? draftCombo : null,
    canSaveRecording: isValidHotkeyCombo(draftCombo),
    needsModifierOrMouseButton: needsModifierOrMouseButton(
      draftCombo.key ? draftCombo : null,
    ),
    invalidReleaseNotice,
    startRecording,
    cancelRecording,
  };
}
