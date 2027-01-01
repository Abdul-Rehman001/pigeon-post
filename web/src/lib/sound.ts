import type { CarrierId } from './config';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer;
  const len = Math.floor(ctx.sampleRate * 0.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

function note(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'square',
  gainPeak = 0.08,
  slideTo?: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  const t0 = ctx.currentTime + startOffset;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) {
    osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.03);
}

function noiseBurst(
  ctx: AudioContext,
  startOffset: number,
  duration: number,
  filterFreq: number,
  gainPeak = 0.06,
  filterType: BiquadFilterType = 'bandpass',
  Q = 1.8
) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, ctx.currentTime + startOffset);
  filter.Q.setValueAtTime(Q, ctx.currentTime + startOffset);
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffset;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(t0);
  src.stop(t0 + duration + 0.02);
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
  note(ctx, 480, 0, 0.04, 'square', 0.025, 360);
}

export function playStamp(enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;
  // Crisp rubber stamp thump + gentle ping
  note(ctx, 180, 0, 0.06, 'triangle', 0.12, 95);
  noiseBurst(ctx, 0, 0.04, 1100, 0.04, 'lowpass', 1.2);
  note(ctx, 880, 0.06, 0.09, 'triangle', 0.05);
}

export function playSeen(enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;
  note(ctx, 660, 0, 0.06, 'triangle', 0.035);
  note(ctx, 880, 0.06, 0.08, 'triangle', 0.035);
}

export function playSend(carrier: CarrierId = 'letter', enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;

  if (carrier === 'superfast') {
    // Zippy whoosh + rising laser-parcel chime
    noiseBurst(ctx, 0, 0.18, 2200, 0.06, 'highpass', 1.0);
    note(ctx, 330, 0, 0.16, 'sawtooth', 0.045, 990);
    note(ctx, 660, 0.12, 0.08, 'square', 0.06);
    note(ctx, 990, 0.18, 0.12, 'triangle', 0.07);
    note(ctx, 1320, 0.25, 0.14, 'triangle', 0.06);
  } else if (carrier === 'pigeon') {
    // Soft wing flaps + cozy coo + upward takeoff whistle
    noiseBurst(ctx, 0, 0.09, 650, 0.07, 'bandpass', 1.4);
    noiseBurst(ctx, 0.11, 0.09, 750, 0.07, 'bandpass', 1.4);
    noiseBurst(ctx, 0.22, 0.11, 880, 0.06, 'bandpass', 1.4);
    note(ctx, 370, 0.05, 0.12, 'sine', 0.08, 430);
    note(ctx, 430, 0.2, 0.14, 'sine', 0.08, 390);
    note(ctx, 659, 0.34, 0.16, 'triangle', 0.06, 880);
  } else {
    // Paper rustle + warm wax seal stamp + satchel tuck chime
    noiseBurst(ctx, 0, 0.14, 1800, 0.045, 'bandpass', 1.6);
    note(ctx, 175, 0.14, 0.09, 'triangle', 0.13, 90);
    note(ctx, 392, 0.24, 0.1, 'square', 0.045);
    note(ctx, 523.25, 0.33, 0.18, 'triangle', 0.07);
  }
}

export function playArrive(enabled = true, carrier: CarrierId = 'letter') {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;

  if (carrier === 'superfast') {
    // Speedy energetic parcel doorbell!
    note(ctx, 880, 0, 0.08, 'square', 0.06);
    note(ctx, 1174.66, 0.08, 0.08, 'square', 0.06);
    note(ctx, 1567.98, 0.16, 0.2, 'triangle', 0.09);
  } else if (carrier === 'pigeon') {
    // Landing wing flutter + cheerful pigeon double-coo!
    noiseBurst(ctx, 0, 0.08, 700, 0.06, 'bandpass', 1.6);
    noiseBurst(ctx, 0.09, 0.07, 560, 0.05, 'bandpass', 1.6);
    note(ctx, 523.25, 0.17, 0.13, 'sine', 0.08, 587.33);
    note(ctx, 783.99, 0.31, 0.22, 'triangle', 0.08);
  } else {
    // Metallic flag clack + classic warm mailbox double-bell
    noiseBurst(ctx, 0, 0.04, 2400, 0.05, 'highpass', 2.0);
    note(ctx, 783.99, 0.05, 0.12, 'square', 0.065);
    note(ctx, 1046.5, 0.18, 0.28, 'triangle', 0.09);
  }
}

export function playOpen(carrier: CarrierId = 'letter', enabled = true) {
  if (!enabled || isSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;

  if (carrier === 'superfast') {
    // Parcel pop + bright confetti sparkle arpeggio!
    note(ctx, 260, 0, 0.06, 'triangle', 0.1, 620);
    noiseBurst(ctx, 0.04, 0.07, 2600, 0.05, 'highpass', 1.2);
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      note(ctx, f, 0.09 + i * 0.055, 0.14, 'triangle', 0.075);
    });
  } else if (carrier === 'pigeon') {
    // Ribbon untie brush + airy soaring scroll chord!
    noiseBurst(ctx, 0, 0.11, 2000, 0.045, 'bandpass', 2.0);
    note(ctx, 392, 0.1, 0.12, 'sine', 0.07);
    note(ctx, 523.25, 0.19, 0.14, 'triangle', 0.07);
    note(ctx, 659.25, 0.28, 0.18, 'triangle', 0.07);
    note(ctx, 783.99, 0.37, 0.24, 'triangle', 0.07);
    note(ctx, 1046.5, 0.46, 0.34, 'sine', 0.09);
  } else {
    // Crisp wax-seal crack + gentle page rustle + warm unfolding chord
    noiseBurst(ctx, 0, 0.04, 1500, 0.08, 'highpass', 1.5);
    note(ctx, 220, 0.01, 0.05, 'sawtooth', 0.055, 140);
    noiseBurst(ctx, 0.08, 0.16, 1700, 0.045, 'bandpass', 1.8);
    note(ctx, 440, 0.18, 0.28, 'triangle', 0.065);
    note(ctx, 554.37, 0.26, 0.28, 'triangle', 0.065);
    note(ctx, 659.25, 0.34, 0.36, 'triangle', 0.075);
  }
}
