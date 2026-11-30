import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Streamer } from "./streamer";

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  binaryType = "arraybuffer";
  sent: Array<string | ArrayBuffer> = [];
  closeCalls = 0;
  private listeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  send(data: string | ArrayBuffer): void {
    this.sent.push(data);
  }

  close(): void {
    this.closeCalls++;
    this.readyState = FakeWebSocket.CLOSED;
    this.emit("close", {});
  }

  emitOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.emit("open", {});
  }

  emitMessage(data: unknown): void {
    this.emit("message", {
      data: typeof data === "string" ? data : JSON.stringify(data),
    });
  }

  private emit(type: string, event: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(event);
    }
  }
}

const noopCallbacks = {
  onPartial: vi.fn(),
  onFinal: vi.fn(),
  onError: vi.fn(),
  onReady: vi.fn(),
  onConfig: vi.fn(),
};

describe("Streamer idle lifecycle", () => {
  const OriginalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    // @ts-expect-error test mock
    globalThis.WebSocket = FakeWebSocket;
  });

  afterEach(() => {
    globalThis.WebSocket = OriginalWebSocket;
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("opens no WebSocket on construction when lazy is true", () => {
    const streamer = new Streamer("http://127.0.0.1:4649", "", noopCallbacks, {
      lazy: true,
    });
    expect(FakeWebSocket.instances).toHaveLength(0);
    streamer.ensureConnected();
    expect(FakeWebSocket.instances).toHaveLength(1);
    streamer.destroy();
  });

  it("closes idle WebSocket when server reports sessionTransport: false", () => {
    const streamer = new Streamer("http://127.0.0.1:4649", "", noopCallbacks, {
      lazy: true,
    });
    streamer.probeConfig();
    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();
    ws.emitMessage({
      type: "config",
      model: "base-q5_1",
      streaming: false,
      sessionTransport: false,
    });

    expect(ws.closeCalls).toBe(1);
    expect(noopCallbacks.onConfig).toHaveBeenCalledWith(
      expect.objectContaining({ sessionTransport: false }),
    );
    // Must not spawn a reconnect timer after intentional close while idle.
    vi.advanceTimersByTime(5_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    streamer.destroy();
  });

  it("closes idle session-transport WebSocket after 60s inactivity without reconnecting", () => {
    const streamer = new Streamer("http://127.0.0.1:4649", "", noopCallbacks, {
      lazy: true,
    });
    streamer.ensureConnected();
    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();
    ws.emitMessage({
      type: "config",
      model: "stt",
      streaming: true,
      sessionTransport: true,
    });
    streamer.markSessionComplete();

    expect(ws.closeCalls).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(ws.closeCalls).toBe(1);

    // Must remain closed (zero reconnect loop) while idle.
    vi.advanceTimersByTime(10_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    streamer.destroy();
  });

  it("flushes buffered audio before deferred commit on session.ready", () => {
    const streamer = new Streamer("http://127.0.0.1:4649", "", noopCallbacks, {
      lazy: true,
    });
    streamer.ensureConnected();
    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();

    // Simulate audio captured and committed before `config`/`session.ready` arrived.
    const internal = streamer as unknown as {
      capturing: boolean;
      sendAudio: (buf: ArrayBuffer) => void;
    };
    internal.capturing = true;
    const chunk = new ArrayBuffer(8);
    internal.sendAudio(chunk);

    streamer.commit();
    // Commit must not be sent yet before config + session.ready.
    expect(ws.sent).toHaveLength(0);

    ws.emitMessage({
      type: "config",
      model: "stt",
      streaming: true,
      sessionTransport: true,
    });
    ws.emitMessage({ type: "session.ready" });

    expect(ws.sent).toHaveLength(2);
    expect(ws.sent[0]).toBe(chunk);
    expect(JSON.parse(ws.sent[1] as string)).toMatchObject({ type: "commit" });
    streamer.destroy();
  });
});
