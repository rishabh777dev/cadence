import {
  type ChildProcessWithoutNullStreams,
  exec,
  execFile,
  spawn,
} from "node:child_process";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAppLogger } from "@cadence-voice/utils";
import { app, clipboard } from "electron";
import { isLinuxTerminalFocused } from "./linux-terminal-focus";
import { getNativeBinaryPath } from "./native-binary";

const log = createAppLogger("paste");

function execAsync(cmd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    exec(cmd, (err) => (err ? reject(err) : resolve()));
  });
}

async function tryExecAsync(cmd: string, label: string): Promise<boolean> {
  try {
    await execAsync(cmd);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`${label} failed: ${message}`);
    return false;
  }
}

function execFileWithOutput(
  path: string,
  args: string[] = [],
  timeoutMs?: number,
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve, reject) => {
    execFile(path, args, { timeout: timeoutMs }, (err, stdout) => {
      if (err) {
        const status = (err as { status?: unknown }).status;
        const exitCode =
          typeof status === "number"
            ? status
            : typeof err.code === "number"
              ? err.code
              : undefined;
        if (exitCode !== undefined) {
          resolve({ code: exitCode, stdout: stdout ?? "" });
        } else {
          reject(err);
        }
      } else {
        resolve({ code: 0, stdout: stdout ?? "" });
      }
    });
  });
}

async function execFileAsync(
  path: string,
  args: string[] = [],
): Promise<number> {
  const { code } = await execFileWithOutput(path, args);
  return code;
}

export function isWaylandSession(): boolean {
  return (
    process.env.XDG_SESSION_TYPE?.toLowerCase() === "wayland" ||
    Boolean(process.env.WAYLAND_DISPLAY)
  );
}

async function pasteMac(): Promise<"native" | "legacy"> {
  const binaryPath = getNativeBinaryPath("macos-fast-paste");
  if (binaryPath) {
    const exitCode = await execFileAsync(binaryPath);
    if (exitCode === 2) {
      log.warn(
        "No accessibility permission (native binary exit 2), falling back to osascript",
      );
      await execAsync(
        `osascript -e 'tell application "System Events" to keystroke "v" using {command down}'`,
      );
      return "legacy";
    } else if (exitCode !== 0) {
      throw new Error(`macos-fast-paste exited with code ${exitCode}`);
    }
    return "native";
  }
  await execAsync(
    `osascript -e 'tell application "System Events" to keystroke "v" using {command down}'`,
  );
  return "legacy";
}

async function pasteWindows(): Promise<"native" | "legacy"> {
  const binaryPath = getNativeBinaryPath("windows-fast-paste");
  if (binaryPath) {
    try {
      const exitCode = await execFileAsync(binaryPath);
      if (exitCode === 0) {
        return "native";
      }
      log.warn(
        `windows-fast-paste exited with code ${exitCode}, falling back to PowerShell SendKeys`,
      );
    } catch (err) {
      log.warn("windows-fast-paste execution failed:", err);
    }
  }
  await execAsync(
    `powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')"`,
  );
  return "legacy";
}

async function copyMac(): Promise<void> {
  await execAsync(
    `osascript -e 'tell application "System Events" to keystroke "c" using {command down}'`,
  );
}

async function isWindowsTerminalFocused(): Promise<boolean> {
  const nativeBin = getNativeBinaryPath("windows-frontmost-app");
  if (!nativeBin) return false;
  try {
    const { code, stdout } = await execFileWithOutput(nativeBin, [], 400);
    if (code !== 0 || !stdout.trim()) return false;
    const parsed = JSON.parse(stdout) as { app?: string; windowTitle?: string };
    const appLower = (parsed.app ?? "").trim().toLowerCase();
    const titleLower = (parsed.windowTitle ?? "").trim().toLowerCase();
    if (
      appLower === "windowsterminal" ||
      appLower === "wt" ||
      appLower === "alacritty" ||
      appLower === "wezterm-gui" ||
      appLower === "kitty" ||
      appLower === "hyper" ||
      appLower === "tabby" ||
      appLower === "mintty" ||
      appLower === "cmd" ||
      appLower === "powershell" ||
      appLower === "pwsh" ||
      appLower === "conhost"
    ) {
      return true;
    }
    if (
      (appLower === "code" ||
        appLower === "cursor" ||
        appLower === "windsurf" ||
        appLower === "zed") &&
      /\b(terminal|powershell|pwsh|cmd|bash|zsh|wsl)\b/.test(titleLower)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function copyWindows(): Promise<void> {
  const isTerminal = await isWindowsTerminalFocused();
  const binaryPath = getNativeBinaryPath("windows-fast-paste");
  if (binaryPath) {
    try {
      const args = isTerminal ? ["--copy", "--terminal"] : ["--copy"];
      const exitCode = await execFileAsync(binaryPath, args);
      if (exitCode === 0) return;
    } catch {}
  }
  const sendKey = isTerminal ? "^+c" : "^c";
  await execAsync(
    `powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${sendKey}')"`,
  );
}

async function copyLinux(): Promise<void> {
  const isTerminal = await isLinuxTerminalFocused();
  if (isWaylandSession()) {
    const cmd = isTerminal
      ? "wtype -M ctrl -M shift -P c -p c -m shift -m ctrl"
      : "wtype -M ctrl -P c -p c -m ctrl";
    if (await tryExecAsync(cmd, "wtype copy")) {
      return;
    }
  }
  const key = isTerminal ? "ctrl+shift+c" : "ctrl+c";
  await tryExecAsync(`xdotool key --clearmodifiers ${key}`, "xdotool copy");
}

type PasteMethod = "native" | "legacy";

let linuxUinputHelper: ChildProcessWithoutNullStreams | null = null;
let linuxUinputReady = false;
let linuxUinputStarting: Promise<boolean> | null = null;
let linuxUinputLineBuffer = "";
let linuxUinputPendingResponse: ((success: boolean) => void) | null = null;
let linuxUinputCommandChain: Promise<unknown> = Promise.resolve();

function settleLinuxUinputResponse(success: boolean): void {
  const resolve = linuxUinputPendingResponse;
  linuxUinputPendingResponse = null;
  resolve?.(success);
}

function clearLinuxUinputHelper(helper: ChildProcessWithoutNullStreams): void {
  if (linuxUinputHelper !== helper) return;
  linuxUinputHelper = null;
  linuxUinputReady = false;
  linuxUinputStarting = null;
  linuxUinputLineBuffer = "";
  settleLinuxUinputResponse(false);
}

function handleLinuxUinputLine(line: string): void {
  if (line === "READY") {
    linuxUinputReady = true;
    return;
  }
  if (line === "OK") {
    settleLinuxUinputResponse(true);
    return;
  }
  if (line.startsWith("ERROR")) {
    log.warn(`Persistent uinput helper: ${line}`);
    settleLinuxUinputResponse(false);
  }
}

export function startLinuxPasteHelper(force = false): Promise<boolean> {
  if (process.platform !== "linux" || (!force && !isWaylandSession())) {
    return Promise.resolve(false);
  }
  if (linuxUinputHelper && linuxUinputReady) {
    return Promise.resolve(true);
  }
  if (linuxUinputStarting) return linuxUinputStarting;

  const binaryPath = getNativeBinaryPath("linux-fast-paste");
  if (!binaryPath) return Promise.resolve(false);

  linuxUinputStarting = new Promise<boolean>((resolve) => {
    const helper = spawn(binaryPath, ["--uinput-server"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    linuxUinputHelper = helper;
    let settled = false;
    let stderr = "";

    const settleStart = (success: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(success);
    };

    const timeout = setTimeout(() => {
      log.warn("Persistent uinput helper timed out during startup");
      settleStart(false);
      helper.kill("SIGTERM");
    }, 2_000);

    helper.stdout.on("data", (data: Buffer) => {
      linuxUinputLineBuffer += data.toString();
      const lines = linuxUinputLineBuffer.split("\n");
      linuxUinputLineBuffer = lines.pop() ?? "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        handleLinuxUinputLine(line);
        if (line === "READY") {
          log.debug("Persistent uinput paste helper ready");
          settleStart(true);
        }
      }
    });

    helper.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    helper.on("error", (err) => {
      log.warn(`Persistent uinput helper error: ${err.message}`);
      settleStart(false);
      clearLinuxUinputHelper(helper);
    });

    helper.on("close", (code) => {
      if (stderr.trim()) {
        log.warn(`Persistent uinput helper failed: ${stderr.trim()}`);
      } else if (linuxUinputReady && code !== 0) {
        log.warn(`Persistent uinput helper exited with code ${code}`);
      }
      settleStart(false);
      clearLinuxUinputHelper(helper);
    });
  });

  return linuxUinputStarting;
}

export function stopLinuxPasteHelper(): void {
  const helper = linuxUinputHelper;
  if (!helper) return;
  clearLinuxUinputHelper(helper);
  if (!helper.stdin.writable) {
    helper.kill("SIGTERM");
    return;
  }

  helper.stdin.end("QUIT\n");
  const forceKill = setTimeout(() => helper.kill("SIGTERM"), 250);
  forceKill.unref();
  helper.once("close", () => clearTimeout(forceKill));
}

async function sendPersistentUinputPaste(
  isTerminal: boolean,
  force = false,
): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if (!(await startLinuxPasteHelper(force))) return false;
    const helper = linuxUinputHelper;
    if (!helper?.stdin.writable) return false;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const settle = (success: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (linuxUinputPendingResponse === settle) {
          linuxUinputPendingResponse = null;
        }
        resolve(success);
      };
      const timeout = setTimeout(() => {
        log.warn("Persistent uinput helper timed out while pasting");
        settle(false);
        clearLinuxUinputHelper(helper);
        helper.kill("SIGTERM");
      }, 1_000);

      linuxUinputPendingResponse = settle;
      const command = isTerminal ? "PASTE_TERMINAL\n" : "PASTE\n";
      helper.stdin.write(command, (err) => {
        if (err) {
          settle(false);
          clearLinuxUinputHelper(helper);
          helper.kill("SIGTERM");
        }
      });
    });
  };

  const result = linuxUinputCommandChain.then(run, run);
  linuxUinputCommandChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function linuxPasteArgs(isTerminal: boolean): string[] {
  return isTerminal ? ["--terminal"] : [];
}

function portalTokenPath(): string {
  return join(app.getPath("userData"), "portal-restore-token");
}

function readPortalToken(): string | null {
  try {
    const token = readFileSync(portalTokenPath(), "utf8").trim();
    return token || null;
  } catch {
    return null;
  }
}

function savePortalToken(token: string): void {
  try {
    writeFileSync(portalTokenPath(), token, "utf8");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`Failed to persist portal restore token: ${message}`);
  }
}

function clearPortalToken(): void {
  try {
    unlinkSync(portalTokenPath());
  } catch {}
}

async function pasteLinuxPortal(isTerminal: boolean): Promise<boolean> {
  const binaryPath = getNativeBinaryPath("linux-fast-paste");
  if (!binaryPath) return false;

  const args = ["--portal", ...linuxPasteArgs(isTerminal)];
  const token = readPortalToken();
  if (token) args.push("--restore-token", token);

  try {
    const { code, stdout } = await execFileWithOutput(binaryPath, args, 15_000);
    if (code === 0) {
      const newToken = stdout.trim().split("\n").pop()?.trim();
      if (newToken) savePortalToken(newToken);
      return true;
    }
    if (token && (code === 2 || code === 3)) {
      clearPortalToken();
    }
    log.warn(`Portal paste failed (exit ${code})`);
    return false;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`Portal paste error: ${message}`);
    return false;
  }
}

async function pasteLinux(isTerminal: boolean): Promise<PasteMethod> {
  const binaryPath = getNativeBinaryPath("linux-fast-paste");
  const wayland = isWaylandSession();

  if (wayland) {
    return pasteLinuxWayland(isTerminal);
  }

  if (binaryPath) {
    const exitCode = await execFileAsync(
      binaryPath,
      linuxPasteArgs(isTerminal),
    );
    if (exitCode === 0) {
      return "native";
    }
    log.warn(`Native paste failed (exit ${exitCode}), falling back to xdotool`);
  }

  try {
    await pasteLinuxLegacy(false, isTerminal);
    return "legacy";
  } catch (err) {
    log.warn("X11 paste backends failed, cross-trying Wayland backends");
    if (await sendPersistentUinputPaste(isTerminal, true)) return "native";
    if (await pasteLinuxPortal(isTerminal)) return "native";
    throw err;
  }
}

async function pasteLinuxWayland(isTerminal: boolean): Promise<PasteMethod> {
  if (await sendPersistentUinputPaste(isTerminal)) {
    return "native";
  }

  log.warn("Persistent uinput paste failed, trying RemoteDesktop portal");
  if (await pasteLinuxPortal(isTerminal)) {
    return "native";
  }

  log.warn("Portal paste failed, falling back to wtype");
  try {
    await pasteLinuxLegacy(true, isTerminal);
    return "legacy";
  } catch (err) {
    log.warn("Wayland paste backends failed, cross-trying X11 backends");
    const binary = getNativeBinaryPath("linux-fast-paste");
    if (binary) {
      const exitCode = await execFileAsync(binary, linuxPasteArgs(isTerminal));
      if (exitCode === 0) return "native";
    }
    try {
      await pasteLinuxLegacy(false, isTerminal);
      return "legacy";
    } catch {
      throw err;
    }
  }
}

async function pasteLinuxLegacy(
  wayland: boolean,
  isTerminal: boolean,
): Promise<void> {
  if (wayland) {
    const cmd = isTerminal
      ? "wtype -M ctrl -M shift -P v -p v -m shift -m ctrl"
      : "wtype -M ctrl -P v -p v -m ctrl";
    const pasted = await tryExecAsync(cmd, "wtype paste");
    if (!pasted) {
      throw new Error("No supported Wayland paste backend succeeded");
    }
  } else {
    const key = isTerminal ? "ctrl+shift+v" : "ctrl+v";
    await execAsync(`xdotool key --clearmodifiers ${key}`);
  }
}

const PASTE_SETTLE_MS: Record<string, number> = {
  darwin: 300,
  win32: 300,
  linux: 300,
};

const PASTE_SETTLE_LEGACY_MS: Record<string, number> = {
  darwin: 500,
  win32: 600,
  linux: 500,
};

function pasteSettleMs(method: PasteMethod): number {
  const override = Number(process.env.FREESTYLE_PASTE_SETTLE_MS);
  if (Number.isFinite(override) && override >= 0) return override;
  const table = method === "native" ? PASTE_SETTLE_MS : PASTE_SETTLE_LEGACY_MS;
  return table[process.platform] ?? 500;
}

const RESTORABLE_TEXT_FORMATS = new Set([
  "text/plain",
  "text/html",
  "text/rtf",
]);

type ClipboardSnapshot =
  | { restorable: false }
  | {
      restorable: true;
      text: string;
      html?: string;
      rtf?: string;
      image?: Electron.NativeImage;
    };

function snapshotClipboard(): ClipboardSnapshot {
  try {
    const formats = clipboard.availableFormats();
    const unknown = formats.filter(
      (f) => !RESTORABLE_TEXT_FORMATS.has(f) && !f.startsWith("image/"),
    );
    if (unknown.length > 0) {
      log.debug(
        `clipboard holds non-restorable formats (${unknown.join(", ")}); leaving transcript on clipboard after paste`,
      );
      return { restorable: false };
    }
    const hasImage = formats.some((f) => f.startsWith("image/"));
    return {
      restorable: true,
      text: clipboard.readText(),
      html: formats.includes("text/html") ? clipboard.readHTML() : undefined,
      rtf: formats.includes("text/rtf") ? clipboard.readRTF() : undefined,
      image: hasImage ? clipboard.readImage() : undefined,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`Failed to snapshot clipboard: ${message}`);
    return { restorable: false };
  }
}

function restoreClipboardDirect(snapshot: ClipboardSnapshot): void {
  if (!snapshot.restorable) return;
  try {
    const data: Electron.Data = {};
    if (snapshot.text !== undefined) data.text = snapshot.text;
    if (snapshot.html !== undefined) data.html = snapshot.html;
    if (snapshot.rtf !== undefined) data.rtf = snapshot.rtf;
    if (snapshot.image && !snapshot.image.isEmpty()) {
      data.image = snapshot.image;
    }
    clipboard.write(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`Failed to restore clipboard directly: ${message}`);
  }
}

function restoreClipboard(
  snapshot: ClipboardSnapshot,
  transcript: string,
): void {
  if (!snapshot.restorable) return;
  try {
    if (clipboard.readText() !== transcript) {
      log.debug("clipboard changed since paste; skipping restore");
      return;
    }
    restoreClipboardDirect(snapshot);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`Failed to restore clipboard: ${message}`);
  }
}

export async function captureSelectedText(): Promise<{
  text: string;
  restoreSnapshot: () => void;
}> {
  const prior = snapshotClipboard();
  const sentinel = `__cadence_capture_${Date.now()}__`;
  clipboard.writeText(sentinel);

  let copiedText = "";
  try {
    switch (process.platform) {
      case "darwin":
        await copyMac();
        break;
      case "win32":
        await copyWindows();
        break;
      default:
        await copyLinux();
        break;
    }

    // Wait for the OS clipboard event loop to update with copied text
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const currentText = clipboard.readText();
      if (currentText !== sentinel) {
        copiedText = currentText;
        break;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`Failed to capture selected text: ${message}`);
  } finally {
    // If nothing was selected/copied, restore user's prior clipboard immediately
    // so screenshots and copied data are never overwritten with sentinel text.
    // When the prior clipboard wasn't restorable (e.g. files), clear the sentinel
    // rather than leaking `__cadence_capture_...__` onto the clipboard.
    if (clipboard.readText() === sentinel) {
      if (prior.restorable) {
        restoreClipboardDirect(prior);
      } else {
        clipboard.clear();
      }
    }
  }

  return {
    text: copiedText,
    restoreSnapshot: () => {
      if (prior.restorable) {
        restoreClipboardDirect(prior);
      } else if (clipboard.readText() === sentinel) {
        clipboard.clear();
      }
    },
  };
}

let pasteChain: Promise<void> = Promise.resolve();

export function pasteIntoFocusedApp(
  text: string,
  beforePaste?: () => Promise<void> | void,
  options?: { appendSpace?: boolean },
): Promise<void> {
  const run = (): Promise<void> =>
    doPasteIntoFocusedApp(text, beforePaste, options?.appendSpace ?? true);
  const result = pasteChain.then(run, run);
  pasteChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function doPasteIntoFocusedApp(
  text: string,
  beforePaste?: () => Promise<void> | void,
  appendSpace: boolean = true,
): Promise<void> {
  // Never log the transcript itself (it's persisted to the shared log file);
  // length is enough to diagnose paste issues.
  log.debug(`pasting ${text?.length ?? 0} chars`);
  if (!text?.trim()) return;

  if (appendSpace) {
    text = `${text} `;
  }

  const prior = snapshotClipboard();
  clipboard.writeText(text);

  let pasted = false;
  try {
    await beforePaste?.();

    let method: PasteMethod = "legacy";
    switch (process.platform) {
      case "darwin":
        method = await pasteMac();
        break;
      case "win32":
        method = await pasteWindows();
        break;
      default: {
        const isTerminal = await isLinuxTerminalFocused();
        if (isTerminal) {
          log.debug("focused app is a terminal, using Ctrl+Shift+V");
        }
        method = await pasteLinux(isTerminal);
        break;
      }
    }
    pasted = true;

    await new Promise((r) => setTimeout(r, pasteSettleMs(method)));
  } finally {
    // When every paste backend failed, the clipboard is the only copy of the
    // transcript the user still has — leave it there instead of restoring.
    if (pasted) {
      restoreClipboard(prior, text);
    }
  }
}
