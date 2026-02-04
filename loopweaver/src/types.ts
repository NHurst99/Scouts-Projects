export type LoopPoints = {
  rewindFromSec: number;
  rewindToSec: number;
  segmentDurationSec: number;
  startEarlySec: number;
  startLateSec: number;
  framesPerSecond: number;
};

export type DebugInfo = {
  strategy: 'cross' | 'global';
  minSimilarityUsed: number;
  frames: number;
  minSegFrames: number;
  matchFrames: number;
  earlyStartFrame: number;
  lateStartFrame: number;
  durationSec: number;
  sampleRate: number;
  hopSize: number;
  framesPerSecond: number;
  waveformMinMax: { min: number; max: number }[];
  avgMatchSimilarity: number;
};

export type LoopMode = 'StartToStart' | 'EndToEnd';
