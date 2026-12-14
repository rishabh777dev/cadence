const DEFAULT_SAMPLE_RATE = 16000;
const MIN_TRIM_SAMPLES = Math.round(DEFAULT_SAMPLE_RATE * 0.35);
const FRAME_MS = 20;
const LEAD_PAD_MS = 180;
const TRAIL_PAD_MS = 220;
const MIN_ACTIVE_PEAK = 0.002;
const FALLBACK_ACTIVE_PEAK = 0.008;

/**
 * Trim dead leading/trailing silence from 16 kHz mono audio while preserving
 * generous consonant padding around speech onset and offset. Returns an empty
 * buffer when the clip contains only digital silence/low static floor so
 * empty hot-key releases never trigger Whisper silence hallucinations.
 */
export function trimSilence(
  samples: Float32Array,
  sampleRate = DEFAULT_SAMPLE_RATE,
): Float32Array {
  if (samples.length === 0) return samples;

  let maxPeak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]!);
    if (abs > maxPeak) maxPeak = abs;
  }

  if (maxPeak < MIN_ACTIVE_PEAK) {
    return new Float32Array(0);
  }

  if (samples.length <= MIN_TRIM_SAMPLES) {
    return samples;
  }

  const frameSize = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const frameCount = Math.floor(samples.length / frameSize);
  if (frameCount < 3) return samples;

  const frameRms = new Float32Array(frameCount);
  const framePeaks = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i]!;
      const abs = v < 0 ? -v : v;
      if (abs > peak) peak = abs;
      sumSq += v * v;
    }
    frameRms[f] = Math.sqrt(sumSq / frameSize);
    framePeaks[f] = peak;
  }

  // Estimate noise floor from the quietest ~20% of frames.
  const sortedRms = Array.from(frameRms).sort((a, b) => a - b);
  const floorIdx = Math.max(0, Math.floor(sortedRms.length * 0.2) - 1);
  const noiseFloor = sortedRms[floorIdx] ?? 0;
  const threshold = Math.max(0.004, Math.min(0.02, noiseFloor * 2.5));

  let firstFrame = -1;
  let lastFrame = -1;
  for (let f = 0; f < frameCount; f++) {
    if (frameRms[f]! >= threshold || framePeaks[f]! >= 0.015) {
      if (firstFrame < 0) firstFrame = f;
      lastFrame = f;
    }
  }

  if (firstFrame < 0) {
    return maxPeak >= FALLBACK_ACTIVE_PEAK ? samples : new Float32Array(0);
  }

  const leadPadSamples = Math.round((sampleRate * LEAD_PAD_MS) / 1000);
  const trailPadSamples = Math.round((sampleRate * TRAIL_PAD_MS) / 1000);
  const startSample = Math.max(0, firstFrame * frameSize - leadPadSamples);
  const endSample = Math.min(
    samples.length,
    (lastFrame + 1) * frameSize + trailPadSamples,
  );

  if (startSample === 0 && endSample === samples.length) {
    return samples;
  }
  return samples.subarray(startSample, endSample);
}
