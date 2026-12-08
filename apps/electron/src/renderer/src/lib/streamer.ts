/**
 * Persistent WebSocket-based audio session transport for STT.
 *
 * A single Streamer instance stays alive across recording sessions.
 * The renderer↔server WebSocket remains open, while the server may keep
 * the upstream STT provider warm or reopen it per recording depending on
 * provider behavior. Some providers stream live partials; others use the
 * same session transport for a single final transcript on commit.
 * Recording sessions are delimited by startCapture / commit / cancel
 * rather than rebuilding the whole client pipeline.
 */

import { getPCMProcessorUrl } from "./pcm-processor";
import { encodeWavFromInt16 } from "./wav";

const TARGET_RATE = 16000;
const IDLE_AUDIO_CLOSE_MS = 30_000;
const IDLE_WS_CLOSE_MS = 60_000;
const MAX_RECONNECT_ATTEMPTS = 3;

export interface StreamerOptions {
  /** Skip opening `/stream` on construction; connect when capture starts or `probeConfig()` runs. */
  lazy?: boolean;
}

export interface StreamerCallbacks {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onCleaned?: (text: string) => void;
  onError: (message: string, code?: string) => void;
  onReady: () => void;
  onConfig: (config: {
    streaming: boolean;
    sessionTransport: boolean;
    model: string;
    providerCategory?: string;
  }) => void;
}

export class Streamer {
  private ws: WebSocket | null = null;
  private pendingChunks: ArrayBuffer[] = [];
  private destroyed = false;
  private streamingSupported = false;
  private sessionTransportSupported = false;
  private configReceived = false;
  private pendingControlMessages: string[] = [];
  private pendingCommitPayload: string | null = null;
  private awaitingCommit = false;
  private intentionalClose = false;
  private reconnectAttempts = 0;
  private audioIdleTimer: ReturnType<typeof setTimeout> | null = null;
  private wsIdleTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly callbacks: StreamerCallbacks;
  private readonly wsUrl: string;
  private currentContext: string | null = null;

  // Capture pipeline — reused across rapid sessions, released when idle
  private ctx: AudioContext | null = null;
  private workletReady = false;
  private source: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private capturing = false;

  // PCM accumulator for REST fallback WAV generation
  private pcmChunks: Int16Array[] = [];
  private pcmSampleCount = 0;

  constructor(
    baseUrl: string,
    token: string,
    callbacks: StreamerCallbacks,
    options?: StreamerOptions,
  ) {
    // Browsers can't set an Authorization header on a WebSocket, so a
    // configured server's bearer token travels as a `?token=` query param
    // (the server authenticates WS upgrades from it). Empty for the local
    // server / no-auth case.
    const wsBase = `${baseUrl.replace(/^http/, "ws")}/stream`;
    this.wsUrl = token
      ? `${wsBase}?token=${encodeURIComponent(token)}`
      : wsBase;
    this.callbacks = callbacks;
    if (!options?.lazy) {
      this.openWebSocket();
    }
  }

  // ------- public API -------

  /** Connect eagerly if not already open/connecting (e.g. overlapping `getUserMedia`). */
  ensureConnected(): void {
    if (this.destroyed) return;
    this.clearWsIdleTimer();
    if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
      this.openWebSocket();
    }
  }

  /** Probe `/stream` config once (fallback for older remote servers without `/api/transcribe/transport`). */
  probeConfig(): void {
    this.ensureConnected();
  }

  setContext(context: string | null): void {
    this.currentContext = context;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      this.sendJSON({ type: "context", context });
    }
  }

  async startCapture(stream: MediaStream): Promise<void> {
    this.clearAudioIdleTimer();
    this.clearWsIdleTimer();
    this.clearReconnectTimer();
    this.awaitingCommit = false;
    this.pendingControlMessages = [];
    this.pendingCommitPayload = null;
    this.ensureConnected();

    this.capturing = true;
    this.pendingChunks = [];
    this.pcmChunks = [];
    this.pcmSampleCount = 0;
    this.sendJSON({ type: "start", context: this.currentContext });

    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioContext();
      this.workletReady = false;
      this.workletNode = null;
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();

    if (!this.workletReady) {
      await this.ctx.audioWorklet.addModule(getPCMProcessorUrl());
      this.workletReady = true;
    }

    try {
      this.source?.disconnect();
    } catch {}

    this.source = this.ctx.createMediaStreamSource(stream);

    if (!this.workletNode) {
      this.workletNode = new AudioWorkletNode(this.ctx, "pcm-processor");
    }

    this.workletNode!.port.postMessage({ type: "reset" });
    this.workletNode!.port.onmessage = (e: MessageEvent) => {
      if (!this.capturing) return;
      const chunk = e.data as ArrayBuffer;
      this.sendAudio(chunk);

      const pcm16 = new Int16Array(chunk);
      this.pcmChunks.push(pcm16);
      this.pcmSampleCount += pcm16.length;
    };
    this.source.connect(this.workletNode);
  }

  commit(): void {
    const audioDurationMs = Math.round(
      (this.pcmSampleCount / TARGET_RATE) * 1000,
    );
    this.awaitingCommit = true;
    this.stopCapture();
    const payload = JSON.stringify({
      type: "commit",
      audioDurationMs,
      context: this.currentContext,
    });
    if (
      this.ws?.readyState === WebSocket.OPEN &&
      this.configReceived &&
      this.sessionTransportSupported
    ) {
      this.flushPendingChunks();
      this.ws.send(payload);
    } else if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      // Defer until `session.ready` flushes pendingChunks so audio always precedes commit.
      this.pendingCommitPayload = payload;
    }
  }

  cancel(): void {
    this.awaitingCommit = false;
    this.pendingControlMessages = [];
    this.pendingCommitPayload = null;
    this.stopCapture();
    this.releaseAudioBuffer();
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "cancel" }));
    }
    this.scheduleWsIdleClose();
  }

  // Encodes the recorded PCM into a WAV blob for the REST fallback. Reads the
  // buffer non-destructively so a retry (e.g. error and timeout both firing)
  // still gets the audio; call `releaseAudioBuffer()` once no longer needed.
  getWavBlob(): Blob | null {
    if (this.pcmSampleCount === 0) return null;
    return encodeWavFromInt16(this.pcmChunks, this.pcmSampleCount, TARGET_RATE);
  }

  getAudioDurationMs(): number {
    return Math.round((this.pcmSampleCount / TARGET_RATE) * 1000);
  }

  /** Free accumulated PCM chunks and pending frames immediately after delivery/fallback. */
  releaseAudioBuffer(): void {
    this.pcmChunks = [];
    this.pcmSampleCount = 0;
    this.pendingChunks = [];
  }

  /** Mark the active session finished so idle WebSocket cleanup timer can start. */
  markSessionComplete(): void {
    this.awaitingCommit = false;
    if (!this.capturing) {
      this.scheduleWsIdleClose();
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.awaitingCommit = false;
    this.clearAudioIdleTimer();
    this.clearWsIdleTimer();
    this.clearReconnectTimer();
    this.stopCapture();
    this.releaseAudioBuffer();
    this.closeWebSocket();
    this.closeAudioContext();
  }

  // ------- internals -------

  private stopCapture(): void {
    this.capturing = false;
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
    }
    try {
      this.source?.disconnect();
    } catch {}
    this.source = null;
    // Suspend immediately so Chromium stops ticking the audio worklet thread
    // between dictations, while staying warm (~1ms resume) for 30s.
    if (this.ctx && this.ctx.state === "running") {
      void this.ctx.suspend().catch(() => {});
    }
    this.scheduleAudioIdleClose();
  }

  private closeAudioContext(): void {
    this.clearAudioIdleTimer();
    this.workletNode = null;
    this.workletReady = false;
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      if (ctx.state !== "closed") {
        void ctx.close().catch(() => {});
      }
    }
  }

  private closeWebSocket(): void {
    this.clearWsIdleTimer();
    this.clearReconnectTimer();
    if (!this.ws) return;
    this.intentionalClose = true;
    const ws = this.ws;
    this.ws = null;
    if (ws.readyState <= WebSocket.OPEN) {
      try {
        ws.close();
      } catch {}
    }
  }

  private clearAudioIdleTimer(): void {
    if (this.audioIdleTimer) {
      clearTimeout(this.audioIdleTimer);
      this.audioIdleTimer = null;
    }
  }

  private scheduleAudioIdleClose(): void {
    this.clearAudioIdleTimer();
    this.audioIdleTimer = setTimeout(() => {
      this.audioIdleTimer = null;
      if (!this.capturing) {
        this.closeAudioContext();
      }
    }, IDLE_AUDIO_CLOSE_MS);
  }

  private clearWsIdleTimer(): void {
    if (this.wsIdleTimer) {
      clearTimeout(this.wsIdleTimer);
      this.wsIdleTimer = null;
    }
  }

  private scheduleWsIdleClose(): void {
    this.clearWsIdleTimer();
    this.wsIdleTimer = setTimeout(() => {
      this.wsIdleTimer = null;
      if (!this.capturing && !this.awaitingCommit) {
        this.closeWebSocket();
      }
    }, IDLE_WS_CLOSE_MS);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendAudio(chunk: ArrayBuffer): void {
    if (
      this.ws?.readyState === WebSocket.OPEN &&
      this.configReceived &&
      this.sessionTransportSupported
    ) {
      this.ws.send(chunk);
      return;
    }
    if (
      this.capturing &&
      (!this.configReceived || this.sessionTransportSupported)
    ) {
      this.pendingChunks.push(chunk);
    }
  }

  private sendJSON(obj: Record<string, unknown>): void {
    const payload = JSON.stringify(obj);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
    } else if (this.ws?.readyState === WebSocket.CONNECTING) {
      this.pendingControlMessages.push(payload);
    }
  }

  private flushPendingChunks(): void {
    if (this.configReceived && !this.sessionTransportSupported) {
      this.pendingChunks = [];
      return;
    }
    if (!this.sessionTransportSupported) return;
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    for (const chunk of this.pendingChunks) {
      this.ws.send(chunk);
    }
    this.pendingChunks = [];
  }

  private openWebSocket(): void {
    if (this.destroyed) return;
    this.intentionalClose = false;
    this.clearReconnectTimer();
    const ws = new WebSocket(this.wsUrl);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.configReceived = false;

    ws.addEventListener("open", () => {
      if (this.ws !== ws || this.destroyed) return;
      this.reconnectAttempts = 0;
      for (const msg of this.pendingControlMessages) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(msg);
        }
      }
      this.pendingControlMessages = [];
    });

    ws.addEventListener("message", (e) => {
      if (this.ws !== ws || typeof e.data !== "string") return;
      let msg: {
        type: string;
        text?: string;
        message?: string;
        code?: string;
        model?: string;
        streaming?: boolean;
        sessionTransport?: boolean;
        providerCategory?: string;
      };
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      switch (msg.type) {
        case "config":
          this.streamingSupported = msg.streaming ?? false;
          this.sessionTransportSupported =
            msg.sessionTransport ?? this.streamingSupported;
          this.configReceived = true;
          if (!this.sessionTransportSupported) {
            this.pendingChunks = [];
            this.pendingControlMessages = [];
            this.pendingCommitPayload = null;
          }
          this.callbacks.onConfig({
            streaming: this.streamingSupported,
            sessionTransport: this.sessionTransportSupported,
            model: msg.model ?? "",
            providerCategory: msg.providerCategory,
          });
          // Non-streaming providers use batch HTTP REST instead of `/stream`, so
          // don't keep an idle WebSocket open when we're not actively capturing.
          if (
            !this.sessionTransportSupported &&
            !this.capturing &&
            !this.awaitingCommit
          ) {
            this.closeWebSocket();
          }
          break;
        case "session.ready":
          this.flushPendingChunks();
          if (this.pendingCommitPayload && ws.readyState === WebSocket.OPEN) {
            const commitPayload = this.pendingCommitPayload;
            this.pendingCommitPayload = null;
            ws.send(commitPayload);
          }
          this.callbacks.onReady();
          break;
        case "partial":
          this.callbacks.onPartial(msg.text ?? "");
          break;
        case "final":
          this.awaitingCommit = false;
          this.callbacks.onFinal(msg.text ?? "");
          this.scheduleWsIdleClose();
          break;
        case "cleaned":
          this.callbacks.onCleaned?.(msg.text ?? "");
          break;
        case "error":
          this.awaitingCommit = false;
          this.pendingCommitPayload = null;
          this.callbacks.onError(msg.message ?? "Unknown error", msg.code);
          this.scheduleWsIdleClose();
          break;
      }
    });

    ws.addEventListener("error", () => {});

    ws.addEventListener("close", () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.pendingChunks = [];
      this.pendingControlMessages = [];
      this.pendingCommitPayload = null;
      const wasIntentional = this.intentionalClose;
      this.intentionalClose = false;
      // Only reconnect if a dictation session is actually active; never keep a
      // background reconnect loop polling while idle.
      if (
        !wasIntentional &&
        !this.destroyed &&
        this.sessionTransportSupported &&
        (this.capturing || this.awaitingCommit) &&
        this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS
      ) {
        const delayMs = 1000 * 2 ** this.reconnectAttempts;
        this.reconnectAttempts++;
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          if (!this.destroyed && (this.capturing || this.awaitingCommit)) {
            this.openWebSocket();
          }
        }, delayMs);
      }
    });
  }
}
