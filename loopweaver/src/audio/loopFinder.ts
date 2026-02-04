import Meyda from 'meyda';
import type { DebugInfo, LoopPoints } from '../types';

// ---------- Math helpers ----------
function unitNorm(vec: number[]): number[] {
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  const n = Math.sqrt(s) + 1e-12;
  return vec.map((v) => v / n);
}

function cosine(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function longestRunOnDiagonals(mask: boolean[][]): [number, number, number] {
  const h = mask.length;
  const w = mask[0]?.length ?? 0;
  let best = 0,
    bi = 0,
    bj = 0;

  for (let k = -h + 1; k < w; k++) {
    const i0 = k >= 0 ? 0 : -k;
    const j0 = k >= 0 ? k : 0;
    const len = Math.min(h - i0, w - j0);
    let run = 0;

    for (let s = 0; s < len; s++) {
      if (mask[i0 + s][j0 + s]) {
        run++;
        if (run > best) {
          best = run;
          bi = i0 + s - run + 1;
          bj = j0 + s - run + 1;
        }
      } else {
        run = 0;
      }
    }
  }
  return [best, bi, bj];
}

function computeMinMax(samples: Float32Array, bins: number) {
  const n = samples.length;
  const out = new Array(Math.max(1, bins)).fill(0).map(() => ({ min: 0, max: 0 }));

  for (let i = 0; i < out.length; i++) {
    const a = Math.floor((i * n) / out.length);
    const b = Math.floor(((i + 1) * n) / out.length);
    let mn = 1,
      mx = -1;

    for (let j = a; j < b; j++) {
      const v = samples[j] ?? 0;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }

    if (b <= a) {
      mn = 0;
      mx = 0;
    }

    out[i] = { min: mn, max: mx };
  }

  return out;
}

// ---------- Feature extraction ----------
export async function extractFeatures(
  audioBuffer: AudioBuffer,
  opts: { frameSize: number; hopSize: number; feature: 'chroma' | 'mfcc' }
): Promise<{ features: number[][]; fps: number }> {
  const { numberOfChannels, sampleRate } = audioBuffer;

  const mono = new Float32Array(audioBuffer.length);
  if (numberOfChannels === 1) mono.set(audioBuffer.getChannelData(0));
  else {
    const a = audioBuffer.getChannelData(0);
    const b = audioBuffer.getChannelData(1);
    for (let i = 0; i < audioBuffer.length; i++) mono[i] = 0.5 * (a[i] + b[i]);
  }

  const { frameSize, hopSize, feature } = opts;
  const frames: number[][] = [];
  const frame = new Float32Array(frameSize);

  const win = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  for (let start = 0; start + frameSize <= mono.length; start += hopSize) {
    for (let i = 0; i < frameSize; i++) frame[i] = mono[start + i] * win[i];

    const res = Meyda.extract(feature, frame, { sampleRate, bufferSize: frameSize }) as number[] | null;
    if (Array.isArray(res)) frames.push(unitNorm(res.map((v) => (Number.isFinite(v) ? v : 0))));
  }

  return { features: frames, fps: sampleRate / hopSize };
}

// ---------- Loop finder ----------
export async function findLoopPoints(
  audioBuffer: AudioBuffer,
  params: {
    frameSize: number;
    hopSize: number;
    feature: 'chroma' | 'mfcc';
    minSegSec: number;
    minSimilarity: number;
    tailGuardSec: number;
  }
): Promise<{ points: LoopPoints; debug: DebugInfo }> {
  const { features: F, fps } = await extractFeatures(audioBuffer, params);

  const T = F.length;
  const durationSec = audioBuffer.duration;
  const minSegFrames = Math.max(1, Math.round(params.minSegSec * fps));
  if (T < 2 * minSegFrames) throw new Error('Audio too short for requested min segment length.');

  const cos = (i: number, j: number) => cosine(F[i], F[j]);

  const thresholds = [
    params.minSimilarity,
    params.minSimilarity - 0.05,
    params.minSimilarity - 0.1,
    0.75,
    0.7,
    0.65,
    0.6,
  ];

  let Lbest = 0,
    iBest = 0,
    jBest = 0,
    usedSim = thresholds[0],
    strategy: 'cross' | 'global' = 'cross';

  const h = Math.floor(T / 2);

  for (const thr of thresholds) {
    const mask: boolean[][] = Array.from({ length: h }, () => new Array(T - h).fill(false));
    for (let i = 0; i < h; i++) {
      for (let j = 0; j < T - h; j++) mask[i][j] = cos(i, h + j) >= thr;
    }

    const [L, i0, j0] = longestRunOnDiagonals(mask);
    if (L >= minSegFrames) {
      Lbest = L;
      iBest = i0;
      jBest = h + j0;
      usedSim = thr;
      strategy = 'cross';
      break;
    }
  }

  if (Lbest < minSegFrames) {
    strategy = 'global';
    const thr = Math.max(0.6, params.minSimilarity - 0.1);

    for (let k = 1; k < T; k++) {
      let run = 0;
      for (let s = 0; s + k < T; s++) {
        if (Math.abs(k) < minSegFrames) continue;
        const ok = cos(s, s + k) >= thr;
        if (ok) {
          run++;
          if (run > Lbest) {
            Lbest = run;
            iBest = s - run + 1;
            jBest = s - run + 1 + k;
          }
        } else {
          run = 0;
        }
      }
    }

    if (Lbest < minSegFrames) throw new Error('No sufficiently long repeated segment found.');
    usedSim = thr;
  }

  let sum = 0;
  for (let t = 0; t < Lbest; t++) sum += cos(iBest + t, jBest + t);
  const avgMatchSimilarity = sum / Math.max(1, Lbest);

  const startEarlySec = iBest / fps;
  const segDurSec = Lbest / fps;
  const startLateSec = jBest / fps;
  const rewindToSec = startEarlySec;
  const rewindFromSec = Math.min(startLateSec + segDurSec, durationSec - params.tailGuardSec);

  const waveformMinMax = computeMinMax(audioBuffer.getChannelData(0), 1600);

  return {
    points: {
      rewindFromSec,
      rewindToSec,
      segmentDurationSec: segDurSec,
      startEarlySec,
      startLateSec,
      framesPerSecond: fps,
    },
    debug: {
      strategy,
      minSimilarityUsed: usedSim,
      frames: T,
      minSegFrames,
      matchFrames: Lbest,
      earlyStartFrame: iBest,
      lateStartFrame: jBest,
      durationSec,
      sampleRate: audioBuffer.sampleRate,
      hopSize: params.hopSize,
      framesPerSecond: fps,
      waveformMinMax,
      avgMatchSimilarity,
    },
  };
}
