import { beforeEach, describe, expect, it } from "vitest";
import createApp from "../src/index.js";
import { getDb } from "../src/lib/db.js";

const app = createApp();

describe("GET /api/transcribe/transport", () => {
  beforeEach(() => {
    getDb().prepare("DELETE FROM model_configs").run();
  });

  it("returns unconfigured when no default voice model is set", async () => {
    const res = await app.request("/api/transcribe/transport");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      configured: false,
      model: "",
      streaming: false,
      sessionTransport: false,
      providerCategory: null,
    });
  });

  it("reports sessionTransport: false for local whisper models", async () => {
    getDb()
      .prepare(
        "INSERT INTO model_configs (provider, model_id, model_name, type, is_default) VALUES (?, ?, ?, 'voice', 1)",
      )
      .run("local-whisper", "local-whisper/base-q5_1", "Whisper Fast");

    const res = await app.request("/api/transcribe/transport");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      configured: true,
      model: "base-q5_1",
      streaming: false,
      sessionTransport: false,
      providerCategory: "local",
    });
  });

  it("reports streaming & sessionTransport capabilities for streaming providers", async () => {
    getDb()
      .prepare(
        "INSERT INTO model_configs (provider, model_id, model_name, type, is_default) VALUES (?, ?, ?, 'voice', 1)",
      )
      .run("soniox", "soniox/stt-rt-preview", "Soniox Realtime");

    const res = await app.request("/api/transcribe/transport");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      configured: true,
      model: "stt-rt-preview",
      streaming: true,
      sessionTransport: true,
      providerCategory: "byok",
    });
  });
});
