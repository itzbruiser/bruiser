import type { BuiltInSfxId } from '../types/bruiser.ts';

export const BUILT_IN_SFX: Array<{ id: BuiltInSfxId; label: string; description: string }> = [
  { id: 'rimshot', label: 'Rimshot', description: 'Ba-dum-tss comedy sting' },
  { id: 'airhorn', label: 'Hype Horn', description: 'Broadcast hype blast' },
  { id: 'victory', label: 'Victory Fanfare', description: 'Trivia & boss win arpeggio' },
  { id: 'buzzer', label: 'Wrong Buzzer', description: 'Game-show buzz' },
  { id: 'shutter', label: 'Camera Shutter', description: 'Screen snapshot click' },
  { id: 'chime', label: 'Alert Chime', description: 'Clean stream notification' },
  { id: 'drumroll', label: 'Drumroll', description: 'Suspense build-up' },
];

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'triangle',
  gainPeak = 0.2,
  endFreq?: number,
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

function playNoiseBurst(ctx: AudioContext, startOffset: number, duration: number, gainPeak = 0.16): void {
  const sampleRate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.35));
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 1800;
  const gain = ctx.createGain();
  gain.gain.value = gainPeak;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(ctx.currentTime + startOffset);
}

export function playBuiltInSfx(id: string): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (id) {
    case 'rimshot':
      playTone(ctx, 180, 0, 0.12, 'triangle', 0.28, 95);
      playTone(ctx, 145, 0.14, 0.12, 'triangle', 0.28, 80);
      playNoiseBurst(ctx, 0.3, 0.35, 0.18);
      break;
    case 'airhorn':
      playTone(ctx, 466, 0, 0.22, 'sawtooth', 0.14);
      playTone(ctx, 587, 0, 0.22, 'sawtooth', 0.12);
      playTone(ctx, 466, 0.25, 0.45, 'sawtooth', 0.15, 452);
      playTone(ctx, 587, 0.25, 0.45, 'sawtooth', 0.13, 570);
      break;
    case 'victory':
      playTone(ctx, 523.25, 0, 0.14, 'triangle', 0.2);
      playTone(ctx, 659.25, 0.12, 0.14, 'triangle', 0.2);
      playTone(ctx, 783.99, 0.24, 0.16, 'triangle', 0.22);
      playTone(ctx, 1046.5, 0.38, 0.42, 'triangle', 0.24);
      break;
    case 'buzzer':
      playTone(ctx, 130, 0, 0.42, 'sawtooth', 0.16, 118);
      playTone(ctx, 138, 0, 0.42, 'square', 0.11, 124);
      break;
    case 'shutter':
      playNoiseBurst(ctx, 0, 0.05, 0.24);
      playNoiseBurst(ctx, 0.08, 0.06, 0.18);
      break;
    case 'drumroll':
      for (let i = 0; i < 12; i += 1) {
        playTone(ctx, 150 + i * 6, i * 0.065, 0.05, 'triangle', 0.12 + i * 0.01, 90);
      }
      playNoiseBurst(ctx, 0.82, 0.32, 0.2);
      break;
    case 'chime':
    default:
      playTone(ctx, 784, 0, 0.16, 'sine', 0.18);
      playTone(ctx, 1046.5, 0.11, 0.28, 'sine', 0.18);
      break;
  }
}

export function playSfxEvent(sfxId: string, dataUrl?: string): void {
  if (dataUrl) {
    try {
      const audio = new Audio(dataUrl);
      audio.volume = 0.85;
      void audio.play().catch(() => {});
      return;
    } catch {
      // Fallback to built-in chime
    }
  }
  playBuiltInSfx(sfxId);
}
