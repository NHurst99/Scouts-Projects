// Meyda ships JS; types are inconsistent across versions.
// This minimal declaration is enough for our usage.

declare module 'meyda' {
  const Meyda: {
    extract: (
      feature: 'chroma' | 'mfcc',
      signal: Float32Array,
      opts: { sampleRate: number; bufferSize: number }
    ) => number[] | null;
  };
  export default Meyda;
}
