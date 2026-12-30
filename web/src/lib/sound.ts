import type { CarrierId } from './config';

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function note(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'square',
  gainPeak = 0.08
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.linearRampToValueAtTime(gainPeak, ctx.currentTime + startOffset + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function isSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('pp_muted') === '1';
  } catch {
    return false;
  }
}

export function setLocalMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('pp_muted', muted ? '1' : '0');
  } catch {
    // ignore
  }
}

export function playTap(enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;
  note(ctx, 520, 0, 0.04, 'square', 0.03);
}

export function playSend(carrier: CarrierId = 'letter', enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;

  if (carrier === 'superfast') {
    note(ctx, 440, 0, 0.06, 'square', 0.07);
    note(ctx, 660, 0.05, 0.06, 'square', 0.07);
    note(ctx, 880, 0.1, 0.09, 'square', 0.07);
    note(ctx, 1175, 0.16, 0.12, 'triangle', 0.08);
  } else if (carrier === 'pigeon') {
    // Fluttering wing trill + rising whistle
    [523, 587, 523, 659, 784].forEach((f, i) => {
      note(ctx, f, i * 0.06, 0.07, 'triangle', 0.09);
    });
  } else {
    // Warm wax stamp thump + gentle send chime
    note(ctx, 196, 0, 0.09, 'triangle', 0.11);
    note(ctx, 392, 0.09, 0.1, 'square', 0.06);
    note(ctx, 523, 0.18, 0.18, 'triangle', 0.08);
  }
}

export function playArrive(enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;
  // Cozy mailbox flag double-bell!
  note(ctx, 784, 0, 0.12, 'square', 0.07);
  note(ctx, 1046.5, 0.13, 0.24, 'triangle', 0.09);
}

export function playOpen(carrier: CarrierId = 'letter', enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;

  if (carrier === 'superfast') {
    // Pop!
    note(ctx, 330, 0, 0.06, 'square', 0.07);
    note(ctx, 660, 0.06, 0.08, 'square', 0.07);
    note(ctx, 988, 0.13, 0.09, 'square', 0.06);
    note(ctx, 1318, 0.21, 0.22, 'triangle', 0.09);
  } else if (carrier === 'pigeon') {
    // Gentle landing + ribbon untie chime
    note(ctx, 392, 0, 0.08, 'triangle', 0.08);
    note(ctx, 523, 0.09, 0.09, 'triangle', 0.08);
    note(ctx, 659, 0.18, 0.1, 'triangle', 0.08);
    note(ctx, 784, 0.28, 0.12, 'triangle', 0.08);
    note(ctx, 1046.5, 0.39, 0.28, 'triangle', 0.09);
  } else {
    // Wax crack + warm unfolding chord
    note(ctx, 220, 0, 0.05, 'sawtooth', 0.05);
    note(ctx, 523, 0.08, 0.26, 'triangle', 0.08);
    note(ctx, 659, 0.16, 0.26, 'triangle', 0.08);
    note(ctx, 784, 0.24, 0.32, 'triangle', 0.08);
  }
}
