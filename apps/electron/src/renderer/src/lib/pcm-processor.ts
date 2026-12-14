/**
 * AudioWorklet processor that buffers, downsamples and encodes audio
 * to 16 kHz PCM16 chunks ready to send over the wire.
 *
 * Uses the AudioWorkletGlobalScope `sampleRate` to compute the
 * downsampling ratio.  Posts ~80 ms Int16Array buffers as transferables.
 */

const PROCESSOR_CODE = `
const TARGET_RATE = 16000;
const TARGET_CHUNK_MS = 40;
const TARGET_RMS = 0.08;
const MAX_AGC_GAIN = 8.0;
const PRE_ROLL_CHUNKS = 4;
const SPEECH_ONSET_RMS = 0.0022;
const SPEECH_ONSET_PEAK = 0.008;
const MAX_GATE_HOLD_CHUNKS = 15;

class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE;
    this.targetChunkSamples = (TARGET_RATE * TARGET_CHUNK_MS) / 1000;
    this.samplesNeeded = Math.ceil(this.targetChunkSamples * this.ratio);
    // Pre-allocated ring buffer — sized well above the 40ms flush interval.
    this.ringLen = this.samplesNeeded * 6;
    this.ring = new Float32Array(this.ringLen);
    this.writePos = 0;
    this.available = 0;
    this.agcGain = 1.0;
    this.speechStarted = false;
    this.silentChunksHeld = 0;
    this.preRoll = [];

    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'reset') {
        this.writePos = 0;
        this.available = 0;
        this.agcGain = 1.0;
        this.speechStarted = false;
        this.silentChunksHeld = 0;
        this.preRoll = [];
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;

    const raw = input[0];
    const len = raw.length;

    // Write incoming samples into the ring buffer
    for (let i = 0; i < len; i++) {
      this.ring[this.writePos] = raw[i];
      this.writePos = (this.writePos + 1) % this.ringLen;
    }
    this.available += len;

    // Flush when we have enough for one target chunk
    while (this.available >= this.samplesNeeded) {
      const readPos = (this.writePos - this.available + this.ringLen) % this.ringLen;
      const outLen = Math.round(this.samplesNeeded / this.ratio);

      // Compute chunk RMS & peak for smooth whisper-mode Adaptive AGC and VAD onset gate
      let sumSq = 0;
      let maxPeak = 0;
      for (let i = 0; i < outLen; i++) {
        const srcIdx = Math.round(i * this.ratio);
        const ringIdx = (readPos + srcIdx) % this.ringLen;
        const v = this.ring[ringIdx] || 0;
        const abs = v < 0 ? -v : v;
        if (abs > maxPeak) maxPeak = abs;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / outLen);
      if (maxPeak >= 0.002 && rms >= 0.0005) {
        let desired = TARGET_RMS / Math.max(rms, 0.005);
        if (desired > MAX_AGC_GAIN) desired = MAX_AGC_GAIN;
        if (desired < 1.0) desired = 1.0;
        if (maxPeak * desired > 0.9) desired = Math.max(1.0, 0.9 / maxPeak);
        // Attack fast when speech turns quiet/loud; avoid pumping on silence
        this.agcGain = this.agcGain * 0.65 + desired * 0.35;
      }
      const gain = Math.min(this.agcGain, maxPeak > 0 ? Math.max(1.0, 0.95 / maxPeak) : 1.0);

      const pcm16 = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const srcIdx = Math.round(i * this.ratio);
        const ringIdx = (readPos + srcIdx) % this.ringLen;
        let s = (this.ring[ringIdx] || 0) * gain;
        if (s > 0.95) {
          s = 0.95 + 0.05 * Math.tanh((s - 0.95) / 0.05);
        } else if (s < -0.95) {
          s = -0.95 + 0.05 * Math.tanh((s + 0.95) / 0.05);
        }
        s = Math.max(-1, Math.min(1, s));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.available -= this.samplesNeeded;

      if (!this.speechStarted) {
        this.silentChunksHeld++;
        if (
          rms >= SPEECH_ONSET_RMS ||
          maxPeak >= SPEECH_ONSET_PEAK ||
          this.silentChunksHeld >= MAX_GATE_HOLD_CHUNKS
        ) {
          this.speechStarted = true;
          for (const buffered of this.preRoll) {
            this.port.postMessage(buffered, [buffered]);
          }
          this.preRoll = [];
          this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
        } else {
          this.preRoll.push(pcm16.buffer);
          if (this.preRoll.length > PRE_ROLL_CHUNKS) {
            this.preRoll.shift();
          }
        }
      } else {
        this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
      }
    }

    return true;
  }
}
registerProcessor('pcm-processor', PCMProcessor);
`;

let blobUrl: string | null = null;

export function getPCMProcessorUrl(): string {
  if (!blobUrl) {
    const blob = new Blob([PROCESSOR_CODE], { type: "application/javascript" });
    blobUrl = URL.createObjectURL(blob);
  }
  return blobUrl;
}
