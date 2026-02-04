import { useEffect, useRef, useState } from 'react';
import { findLoopPoints } from './audio/loopFinder';
import { usePlayEngine } from './audio/usePlayEngine';
import { Timeline } from './components/Timeline';
import { Slider } from './components/Slider';
import type { DebugInfo, LoopMode, LoopPoints } from './types';

/**
 * Loop Finder — Mobile-first React App (Web Audio + Meyda)
 */

export default function App() {
  // file + decode
  const [file, setFile] = useState<File | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // params
  const [feature, setFeature] = useState<'chroma' | 'mfcc'>('chroma');
  const [frameSize, setFrameSize] = useState(4096);
  const [hopSize, setHopSize] = useState(2048);
  const [minSegSec, setMinSegSec] = useState(6);
  const [minSimilarity, setMinSimilarity] = useState(0.85);
  const [tailGuardSec, setTailGuardSec] = useState(1.0);
  const [loopMode, setLoopMode] = useState<LoopMode>('StartToStart');
  const [crossfade, setCrossfade] = useState(true);
  const [crossfadeMs, setCrossfadeMs] = useState(250);
  const [zoom, setZoom] = useState(1);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // results
  const [points, setPoints] = useState<LoopPoints | undefined>(undefined);
  const [debug, setDebug] = useState<DebugInfo | undefined>(undefined);

  // engine
  const engine = usePlayEngine(audioBuffer);
  const [playhead, setPlayhead] = useState(0);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const lastPosRef = useRef(0);

  // decode + auto analyze
  useEffect(() => {
    (async () => {
      if (!file) {
        setAudioBuffer(null);
        setPoints(undefined);
        setDebug(undefined);
        return;
      }

      setError(null);
      setLoading(true);
      setAnalyzing(false);

      try {
        const arr = await file.arrayBuffer();
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const buf = await ctx.decodeAudioData(arr.slice(0));
        setAudioBuffer(buf);
        await ctx.close();

        setAnalyzing(true);
        const { points, debug } = await findLoopPoints(buf, {
          frameSize,
          hopSize,
          feature,
          minSegSec,
          minSimilarity,
          tailGuardSec,
        });
        setPoints(points);
        setDebug(debug);
      } catch (e: any) {
        setError(e?.message ?? String(e));
      } finally {
        setAnalyzing(false);
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // default crossfade length = segment duration
  useEffect(() => {
    if (points) setCrossfadeMs(Math.max(50, Math.round(points.segmentDurationSec * 1000)));
  }, [points]);

  // playhead + loop logic
  useEffect(() => {
    const id = setInterval(() => {
      const pos = engine.nowPosSec();
      setPlayhead(pos);

      if (!loopEnabled || !points) {
        lastPosRef.current = pos;
        return;
      }

      const start2 = points.startLateSec;
      const end2 = points.startLateSec + points.segmentDurationSec;

      const crossed = (t: number) => lastPosRef.current < t && pos >= t;

      if (loopMode === 'StartToStart' && crossed(start2)) {
        if (crossfade) {
          const effMs = Math.min(crossfadeMs, Math.round(points.segmentDurationSec * 1000));
          engine.crossfadeTo(points.startEarlySec, effMs);
        } else {
          engine.seek(points.startEarlySec, true);
        }
      } else if (loopMode === 'EndToEnd' && crossed(start2)) {
        if (crossfade) {
          const effMs = Math.min(crossfadeMs, Math.round(points.segmentDurationSec * 1000));
          const effSec = effMs / 1000;
          const end1 = points.startEarlySec + points.segmentDurationSec;
          const targetStart = Math.max(0, end1 - effSec);
          engine.crossfadeTo(targetStart, effMs);
        } else {
          const end1 = points.startEarlySec + points.segmentDurationSec;
          if (crossed(end2)) engine.seek(end1, true);
        }
      }

      lastPosRef.current = pos;
    }, 33);

    return () => clearInterval(id);
  }, [engine, loopEnabled, points, loopMode, crossfade, crossfadeMs]);

  async function analyze() {
    if (!audioBuffer) return;
    setError(null);

    try {
      setAnalyzing(true);
      const { points, debug } = await findLoopPoints(audioBuffer, {
        frameSize,
        hopSize,
        feature,
        minSegSec,
        minSimilarity,
        tailGuardSec,
      });
      setPoints(points);
      setDebug(debug);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setAnalyzing(false);
    }
  }

  function exportJson() {
    if (!points || !debug) return;
    const payload = {
      points,
      debug,
      params: { feature, frameSize, hopSize, minSegSec, minSimilarity, tailGuardSec, loopMode, crossfade, crossfadeMs },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'loop_points.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  const baseWidth = typeof window !== 'undefined' ? Math.min(860, window.innerWidth - 32) : 360;
  const timelineWidth = Math.round(baseWidth * zoom);

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0b', color: '#f1f5f9' }}>
      <div style={{ maxWidth: 520, margin: '0 auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <header>
          <h1 style={{ fontSize: 28, margin: 0 }}>Loop Finder (Web)</h1>
          <p style={{ color: '#94a3b8', marginTop: 6 }}>Find repeated segments and loop seamlessly (Web Audio + meyda).</p>
        </header>

        {(loading || analyzing) && (
          <div style={{ borderRadius: 14, padding: 10, background: '#111827', fontSize: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
            <span style={{ display: 'inline-block', height: 10, width: 10, borderRadius: 999, background: '#2dd4bf' }} />
            <span>{loading ? 'Decoding audio…' : 'Analyzing… hang tight'}</span>
          </div>
        )}

        <section style={{ borderRadius: 18, padding: 14, background: '#0f172a' }}>
          <label style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>Audio file</label>
          <input type="file" accept="audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12, alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>Loop mode</div>
              <select value={loopMode} onChange={(e) => setLoopMode(e.target.value as LoopMode)}>
                <option value="StartToStart">Start of 2nd → Start of 1st</option>
                <option value="EndToEnd">End of 2nd → End of 1st</option>
              </select>
            </div>

            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={loopEnabled} onChange={(e) => setLoopEnabled(e.target.checked)} />
              Enable looping
            </label>

            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={crossfade} onChange={(e) => setCrossfade(e.target.checked)} />
              Enable crossfade
            </label>

            <button onClick={() => (engine.isPlaying() ? engine.pause() : engine.play())} disabled={!audioBuffer || analyzing}>
              {engine.isPlaying() ? 'Pause' : 'Play'}
            </button>
            <button onClick={() => engine.seek(0, engine.isPlaying())} disabled={!audioBuffer || analyzing}>
              Reload
            </button>
          </div>
        </section>

        <section style={{ borderRadius: 18, padding: 10, background: '#0f172a' }}>
          <div
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => {
              if (!audioBuffer || analyzing) return;
              const rect = (e.target as HTMLElement).getBoundingClientRect();
              const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              const sec = x * (audioBuffer?.duration ?? 0);
              engine.seek(sec, engine.isPlaying());
            }}
          >
            <Timeline
              width={timelineWidth}
              height={170}
              duration={audioBuffer?.duration ?? 0}
              playhead={playhead}
              points={points}
              waveform={debug?.waveformMinMax}
              loopMode={loopMode}
            />
          </div>
          <div style={{ marginTop: 8, fontSize: 12, color: '#94a3b8' }}>
            {audioBuffer ? (
              <span>
                {playhead.toFixed(2)} / {audioBuffer.duration.toFixed(2)}s{points ? ` | seg ${points.segmentDurationSec.toFixed(2)}s` : ''}
              </span>
            ) : (
              <span>Load a track to see the timeline.</span>
            )}
          </div>
        </section>

        <section style={{ borderRadius: 18, background: '#0f172a' }}>
          <button
            onClick={() => setShowAdvanced((v) => !v)}
            style={{ width: '100%', textAlign: 'left', padding: 12, background: 'transparent', color: '#e2e8f0', border: 'none' }}
          >
            Advanced Options — <span style={{ color: '#94a3b8' }}>{showAdvanced ? 'Hide' : 'Show'}</span>
          </button>

          {showAdvanced && (
            <div style={{ padding: 12, borderTop: '1px solid rgba(148,163,184,0.18)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 14, color: '#cbd5e1' }}>Feature</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => setFeature('chroma')} style={{ opacity: feature === 'chroma' ? 1 : 0.6 }}>
                    Chroma
                  </button>
                  <button onClick={() => setFeature('mfcc')} style={{ opacity: feature === 'mfcc' ? 1 : 0.6 }}>
                    MFCC
                  </button>
                </div>
              </div>

              <Slider label="Crossfade (ms)" min={50} max={8000} step={10} value={crossfadeMs} setValue={setCrossfadeMs} />
              <Slider label="Min segment (s)" min={2} max={20} step={0.5} value={minSegSec} setValue={setMinSegSec} />
              <Slider label="Min similarity" min={0.6} max={0.98} step={0.01} value={minSimilarity} setValue={setMinSimilarity} />
              <Slider label="Frame size" min={1024} max={8192} step={256} value={frameSize} setValue={setFrameSize} />
              <Slider label="Hop size" min={256} max={8192} step={128} value={hopSize} setValue={setHopSize} />
              <Slider label="Tail guard (s)" min={0} max={3} step={0.1} value={tailGuardSec} setValue={setTailGuardSec} />
              <Slider label="Zoom" min={0.5} max={3} step={0.1} value={zoom} setValue={setZoom} />

              <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                <button onClick={analyze} disabled={!audioBuffer || analyzing}>
                  Re-analyze
                </button>
                <button onClick={exportJson} disabled={!points} style={{ marginLeft: 'auto' }}>
                  Export JSON
                </button>
              </div>

              {debug && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 10,
                    borderRadius: 12,
                    background: 'rgba(0,0,0,0.25)',
                    border: '1px solid rgba(148,163,184,0.18)',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    fontSize: 12,
                    color: '#cbd5e1',
                  }}
                >
                  <div>strategy: {debug.strategy}</div>
                  <div>minSimUsed: {debug.minSimilarityUsed.toFixed(2)}</div>
                  <div>avgSim: {debug.avgMatchSimilarity.toFixed(3)}</div>
                  <div>frames: {debug.frames}</div>
                  <div>matchFrames: {debug.matchFrames}</div>
                  <div>fps: {debug.framesPerSecond.toFixed(2)}</div>
                </div>
              )}
            </div>
          )}
        </section>

        {error && <div style={{ color: '#fca5a5', background: 'rgba(127,29,29,0.25)', padding: 10, borderRadius: 12 }}>{error}</div>}

        <footer style={{ padding: '24px 0', textAlign: 'center', fontSize: 12, color: '#94a3b8' }}>
          Web Audio + meyda
        </footer>
      </div>
    </div>
  );
}
