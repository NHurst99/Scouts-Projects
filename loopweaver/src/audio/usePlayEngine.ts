import { useRef } from 'react';

// ---------- WebAudio engine ----------
export function usePlayEngine(buffer: AudioBuffer | null) {
  const ctxRef = useRef<AudioContext | null>(null);
  // Support multiple concurrent sources during crossfade
  const nodesRef = useRef<AudioBufferSourceNode[]>([]);
  const gainsRef = useRef<GainNode[]>([]);
  const startTimeRef = useRef(0);
  const offsetRef = useRef(0);
  const playingRef = useRef(false);

  function ensureCtx() {
    if (!ctxRef.current) ctxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    return ctxRef.current!;
  }

  function nowPosSec() {
    const ctx = ctxRef.current;
    return playingRef.current && ctx ? offsetRef.current + (ctx.currentTime - startTimeRef.current) : offsetRef.current;
  }

  function stopAll() {
    for (const n of nodesRef.current) {
      try {
        n.stop();
      } catch {
        // ignore
      }
      n.disconnect();
    }
    for (const g of gainsRef.current) {
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    }
    nodesRef.current = [];
    gainsRef.current = [];
  }

  function startAt(offsetSec: number) {
    if (!buffer) return;
    const ctx = ensureCtx();
    stopAll();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 1;
    src.connect(g).connect(ctx.destination);
    src.start(0, Math.max(0, Math.min(offsetSec, buffer.duration - 0.001)));
    nodesRef.current = [src];
    gainsRef.current = [g];
    startTimeRef.current = ctx.currentTime;
    offsetRef.current = offsetSec;
    playingRef.current = true;
  }

  function play() {
    if (!buffer) return;
    const ctx = ensureCtx();
    if (ctx.state === 'suspended') ctx.resume();
    startAt(offsetRef.current);
  }

  function pause() {
    const pos = nowPosSec();
    stopAll();
    offsetRef.current = pos;
    playingRef.current = false;
  }

  function seek(sec: number, keepPlaying: boolean) {
    const clamped = Math.max(0, Math.min(sec, (buffer?.duration ?? 0) - 0.001));
    if (keepPlaying) startAt(clamped);
    else {
      stopAll();
      offsetRef.current = clamped;
    }
  }

  function crossfadeTo(targetSec: number, ms: number) {
    if (!buffer) return;
    const ctx = ensureCtx();

    const srcNew = ctx.createBufferSource();
    srcNew.buffer = buffer;
    const gNew = ctx.createGain();
    gNew.gain.value = 0;
    srcNew.connect(gNew).connect(ctx.destination);
    srcNew.start(0, Math.max(0, Math.min(targetSec, buffer.duration - 0.001)));

    const t0 = ctx.currentTime;
    const dur = Math.max(0.05, ms / 1000);
    const t1 = t0 + dur;

    // Fade out all existing gains; fade in the new one
    for (const g of gainsRef.current) {
      try {
        g.gain.setValueAtTime(g.gain.value, t0);
        g.gain.linearRampToValueAtTime(0, t1);
      } catch {
        // ignore
      }
    }
    gNew.gain.setValueAtTime(0, t0);
    gNew.gain.linearRampToValueAtTime(1, t1);

    nodesRef.current.push(srcNew);
    gainsRef.current.push(gNew);

    setTimeout(() => {
      const keep = nodesRef.current.indexOf(srcNew);
      nodesRef.current.forEach((n, idx) => {
        if (idx !== keep) {
          try {
            n.stop();
          } catch {
            // ignore
          }
          n.disconnect();
        }
      });
      gainsRef.current.forEach((g, idx) => {
        if (idx !== keep) {
          try {
            g.disconnect();
          } catch {
            // ignore
          }
        }
      });
      nodesRef.current = keep >= 0 ? [srcNew] : [];
      gainsRef.current = keep >= 0 ? [gNew] : [];
    }, Math.max(60, ms + 30));

    // Update timeline anchoring to the *new* stream starting at t0
    startTimeRef.current = t0;
    offsetRef.current = targetSec;
    playingRef.current = true;
  }

  return {
    play,
    pause,
    seek,
    crossfadeTo,
    nowPosSec,
    isPlaying: () => playingRef.current,
    duration: () => buffer?.duration ?? 0,
  };
}
