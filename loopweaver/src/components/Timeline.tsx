import { useEffect, useRef } from 'react';
import type { LoopMode, LoopPoints } from '../types';

export function Timeline({
  width,
  height,
  duration,
  playhead,
  points,
  waveform,
  loopMode,
}: {
  width: number;
  height: number;
  duration: number;
  playhead: number;
  points?: LoopPoints;
  waveform?: { min: number; max: number }[];
  loopMode: LoopMode;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.floor(width * dpr);
    c.height = Math.floor(height * dpr);

    const g = c.getContext('2d');
    if (!g) return;

    const ctx = g;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0b0c';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let i = 1; i < 8; i++) {
      const x = (i * width) / 8;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    if (waveform?.length) {
      const mid = height / 2;
      ctx.strokeStyle = 'rgba(120,180,255,0.7)';
      for (let i = 0; i < waveform.length; i++) {
        const x = (i / (waveform.length - 1)) * width;
        const y1 = mid - waveform[i].max * (height * 0.45);
        const y2 = mid - waveform[i].min * (height * 0.45);
        ctx.beginPath();
        ctx.moveTo(x, y1);
        ctx.lineTo(x, y2);
        ctx.stroke();
      }
    }

    function band(start: number, dur: number, color: string) {
      if (!duration || dur <= 0) return;
      const x = (start / duration) * width;
      const w = Math.max(1, (dur / duration) * width);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(x, 4, w, height - 8);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.strokeRect(x, 4, w, height - 8);
    }

    if (points) {
      band(points.startEarlySec, points.segmentDurationSec, '#20c997');
      band(points.startLateSec, points.segmentDurationSec, '#ffb86b');
    }

    if (points) {
      const trigger = loopMode === 'StartToStart' ? points.startLateSec : points.startLateSec + points.segmentDurationSec;
      const x = Math.max(0, Math.min(width, (trigger / duration) * width));
      ctx.strokeStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    const xh = Math.max(0, Math.min(width, (playhead / duration) * width));
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xh, 0);
    ctx.lineTo(xh, height);
    ctx.stroke();
  }, [width, height, duration, playhead, points, waveform, loopMode]);

  return <canvas ref={canvasRef} style={{ width, height }} />;
}
