import { describe, expect, it } from "vitest";
import { trimSilence } from "./audio-vad";

describe("trimSilence", () => {
  it("returns empty array for dead digital silence or sub-floor hum", () => {
    const empty = new Float32Array(16000);
    expect(trimSilence(empty, 16000).length).toBe(0);

    const lowHum = new Float32Array(16000).fill(0.0008);
    expect(trimSilence(lowHum, 16000).length).toBe(0);
  });

  it("trims leading and trailing silence while preserving speech + pad", () => {
    const rate = 16000;
    const total = rate * 3; // 3 seconds
    const buf = new Float32Array(total);
    // Speech burst from 1.0s to 1.5s (amplitude 0.15)
    for (let i = rate; i < Math.round(rate * 1.5); i++) {
      buf[i] = Math.sin((i / rate) * Math.PI * 2 * 220) * 0.15;
    }

    const trimmed = trimSilence(buf, rate);
    // Should be around 0.5s speech + 0.18s lead pad + 0.22s trail pad (~0.9s = 14400 samples)
    expect(trimmed.length).toBeGreaterThan(rate * 0.7);
    expect(trimmed.length).toBeLessThan(rate * 1.2);
  });

  it("preserves short non-silent bursts intact", () => {
    const burst = new Float32Array(3200).fill(0.08); // 200ms
    expect(trimSilence(burst, 16000)).toBe(burst);
  });
});
