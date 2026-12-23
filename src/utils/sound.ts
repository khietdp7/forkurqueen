/** Tiny synthesised cues, so no audio files need licensing or loading. */
import { useApp } from '@/app/store';

let ctx: AudioContext | null = null;
const CUES = {
  move: [[210, 0.05]],
  capture: [[150, 0.07]],
  good: [
    [520, 0.08],
    [780, 0.12],
  ],
  bad: [
    [220, 0.1],
    [165, 0.16],
  ],
  end: [
    [392, 0.12],
    [523, 0.2],
  ],
} as const;

export function cue(kind: keyof typeof CUES) {
  if (!useApp.getState().settings.sound) return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    for (const [freq, len] of CUES[kind]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = kind === 'move' || kind === 'capture' ? 'triangle' : 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + len);
      t += len * 0.8;
    }
  } catch {
    // Audio is decoration; never let it break a move.
  }
}
