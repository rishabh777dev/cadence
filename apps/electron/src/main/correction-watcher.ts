import { execFile } from "node:child_process";
import { createAppLogger } from "@cadence-voice/utils";
import { getNativeBinaryPath } from "./native-binary";

const log = createAppLogger("correction-watcher");

const WATCH_DELAY_MS = 7500;
const MIN_CHECK_AGE_MS = 2000;
const FIELD_READ_TIMEOUT_MS = 1500;

const BLOCKED_APPS = new Set([
  "1password",
  "bitwarden",
  "keepass",
  "keepassxc",
  "lastpass",
  "dashlane",
  "windowsterminal",
  "powershell",
  "pwsh",
  "cmd",
  "conhost",
  "terminal",
  "iterm2",
  "alacritty",
  "kitty",
  "warp",
  "wezterm",
  "ghostty",
  "hyper",
  "mintty",
]);

interface PendingWatch {
  pastedText: string;
  pastedApp: string;
  pastedAt: number;
  timer: ReturnType<typeof setTimeout>;
}

interface FocusedFieldSnapshot {
  app: string;
  text: string;
}

let pendingWatch: PendingWatch | null = null;
let flushInFlight = false;

function normalizeApp(name: string | undefined): string {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, "");
}

function getFocusedTextBinaryName(): string | null {
  if (process.platform === "win32") return "windows-focused-text";
  if (process.platform === "darwin") return "macos-focused-text";
  return null;
}

function readFocusedFieldSnapshot(): Promise<FocusedFieldSnapshot | null> {
  const binName = getFocusedTextBinaryName();
  if (!binName) return Promise.resolve(null);
  const binPath = getNativeBinaryPath(binName);
  if (!binPath) return Promise.resolve(null);

  return new Promise((resolve) => {
    execFile(binPath, [], { timeout: FIELD_READ_TIMEOUT_MS }, (err, stdout) => {
      if (err || !stdout) {
        resolve(null);
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim()) as {
          app?: unknown;
          text?: unknown;
        };
        if (typeof parsed.text !== "string") {
          resolve(null);
          return;
        }
        resolve({
          app: typeof parsed.app === "string" ? parsed.app : "",
          text: parsed.text,
        });
      } catch {
        resolve(null);
      }
    });
  });
}

function tokenizeSimple(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function stripToken(raw: string): string {
  return raw.replace(/^[\s"'`([{]+|[\s"'`)\].,!?;:]+$/g, "").toLowerCase();
}

/**
 * Extract the slice of `fieldText` corresponding to `pastedText` so surrounding
 * notes in the same input box don't pollute the diff.
 */
function isolateEditedSegment(
  pastedText: string,
  fieldText: string,
): string | null {
  const pasted = pastedText.trim();
  const field = fieldText.trim();
  if (!pasted || !field || field === pasted) return null;

  const pWords = tokenizeSimple(pasted);
  const fWords = tokenizeSimple(field);
  if (pWords.length === 0 || fWords.length === 0) return null;

  const pCore = pWords.map(stripToken);
  const fCore = fWords.map(stripToken);
  const anchorLen = Math.min(3, pCore.length);
  let startIdx = -1;
  for (let i = 0; i <= fCore.length - anchorLen; i++) {
    let hits = 0;
    for (let k = 0; k < anchorLen; k++) {
      if (fCore[i + k] && fCore[i + k] === pCore[k]) hits++;
    }
    if (hits >= Math.min(2, anchorLen)) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) {
    return fWords.length <= pWords.length + 4 ? field : null;
  }

  const tailTarget = pCore[pCore.length - 1];
  const minEnd = Math.max(startIdx, startIdx + pCore.length - 4);
  const maxEnd = Math.min(fWords.length - 1, startIdx + pWords.length + 4);
  let endIdx = Math.min(fWords.length - 1, startIdx + pWords.length - 1);
  for (let j = maxEnd; j >= minEnd; j--) {
    if (fCore[j] && fCore[j] === tailTarget) {
      endIdx = j;
      break;
    }
  }

  const slice = fWords
    .slice(startIdx, endIdx + 1)
    .join(" ")
    .trim();
  return slice && slice !== pasted ? slice : null;
}

export interface WatchCallbacks {
  getCurrentAppName: () => Promise<string>;
  submitLearnCorrection: (
    originalText: string,
    editedText: string,
  ) => Promise<void>;
}

export function clearPendingCorrectionWatch(): void {
  if (!pendingWatch) return;
  clearTimeout(pendingWatch.timer);
  pendingWatch = null;
}

/**
 * Flush any active post-paste correction watch early (e.g. before starting a
 * new dictation) if the user had at least ~2s to fix typos after pasting.
 */
export async function flushPendingCorrectionWatch(
  callbacks: WatchCallbacks,
): Promise<void> {
  const watch = pendingWatch;
  if (!watch || flushInFlight) return;
  clearTimeout(watch.timer);
  pendingWatch = null;

  if (Date.now() - watch.pastedAt < MIN_CHECK_AGE_MS) {
    return;
  }

  flushInFlight = true;
  try {
    const snapshot = await readFocusedFieldSnapshot();
    if (!snapshot) return;

    const currentApp =
      normalizeApp(snapshot.app) ||
      normalizeApp(await callbacks.getCurrentAppName().catch(() => ""));
    if (watch.pastedApp && currentApp && currentApp !== watch.pastedApp) {
      return;
    }

    const editedText = isolateEditedSegment(watch.pastedText, snapshot.text);
    if (!editedText) return;

    await callbacks.submitLearnCorrection(watch.pastedText, editedText);
  } catch (err) {
    log.debug(
      `Correction watcher skipped: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    flushInFlight = false;
  }
}

/**
 * Start observing the focused non-password input field after pasting so
 * immediate user typo/brand fixes can be learned automatically.
 */
export function schedulePostPasteCorrectionWatch(
  params: {
    text: string;
    appName: string;
    enabled: boolean;
  },
  callbacks: WatchCallbacks,
): void {
  clearPendingCorrectionWatch();
  if (!params.enabled) return;

  const trimmed = params.text.trim();
  if (trimmed.length < 4 || trimmed.length > 2000) return;

  const appNormalized = normalizeApp(params.appName);
  if (appNormalized && BLOCKED_APPS.has(appNormalized)) return;

  pendingWatch = {
    pastedText: trimmed,
    pastedApp: appNormalized,
    pastedAt: Date.now(),
    timer: setTimeout(() => {
      void flushPendingCorrectionWatch(callbacks);
    }, WATCH_DELAY_MS),
  };
}
