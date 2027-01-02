import type { BuiltInSfxId } from '../types/bruiser.ts';

export const BUILT_IN_SFX: Array<{ id: BuiltInSfxId; label: string; description: string }> = [
  { id: 'rimshot', label: 'Rimshot', description: 'Ba-dum-tss comedy sting' },
  { id: 'airhorn', label: 'Hype Horn', description: 'Stadium triple-blast airhorn' },
  { id: 'victory', label: 'Victory Fanfare', description: 'Brass triumph chord & chimes' },
  { id: 'buzzer', label: 'Wrong Buzzer', description: 'Harsh game-show buzz' },
  { id: 'shutter', label: 'Camera Shutter', description: 'Crisp DSLR mirror & click' },
  { id: 'chime', label: 'Alert Chime', description: 'Warm glassy bell ding' },
  { id: 'drumroll', label: 'Drumroll', description: 'Concert snare roll + crash' },
];

let sharedCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;
let cachedSoftClipCurve: Float32Array<ArrayBuffer> | null = null;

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

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buf;
  return buf;
}

function getSoftClipCurve(amount = 3.2): Float32Array<ArrayBuffer> {
  if (cachedSoftClipCurve) return cachedSoftClipCurve;
  const samples = 1024;
  const ab = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(ab);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  cachedSoftClipCurve = curve;
  return curve;
}

function createMasterBus(ctx: AudioContext, level = 0.85): DynamicsCompressorNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.setValueAtTime(-10, ctx.currentTime);
  comp.knee.setValueAtTime(12, ctx.currentTime);
  comp.ratio.setValueAtTime(4, ctx.currentTime);
  comp.attack.setValueAtTime(0.004, ctx.currentTime);
  comp.release.setValueAtTime(0.14, ctx.currentTime);

  const master = ctx.createGain();
  master.gain.setValueAtTime(level, ctx.currentTime);
  comp.connect(master);
  master.connect(ctx.destination);
  return comp;
}

function triggerFilteredNoise(
  ctx: AudioContext,
  dest: AudioNode,
  startTime: number,
  duration: number,
  filterType: BiquadFilterType,
  freqStart: number,
  q: number,
  gainPeak: number,
  attack = 0.002,
  freqEnd?: number,
): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const offset = Math.random() * 0.8;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freqStart, startTime);
  if (freqEnd !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + duration);
  }
  filter.Q.setValueAtTime(q, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(startTime, offset, duration + 0.04);
}

function triggerSnareHit(
  ctx: AudioContext,
  dest: AudioNode,
  startTime: number,
  velocity = 1,
  tight = true,
): void {
  // Drumhead membrane tone
  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(tight ? 225 : 195, startTime);
  body.frequency.exponentialRampToValueAtTime(tight ? 128 : 112, startTime + 0.065);
  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(0.42 * velocity, startTime + 0.002);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + (tight ? 0.085 : 0.12));
  body.connect(bodyGain);
  bodyGain.connect(dest);
  body.start(startTime);
  body.stop(startTime + 0.15);

  // Subtle shell pitch crack
  const crack = ctx.createOscillator();
  const crackGain = ctx.createGain();
  crack.type = 'sine';
  crack.frequency.setValueAtTime(360, startTime);
  crack.frequency.exponentialRampToValueAtTime(160, startTime + 0.03);
  crackGain.gain.setValueAtTime(0.25 * velocity, startTime);
  crackGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.04);
  crack.connect(crackGain);
  crackGain.connect(dest);
  crack.start(startTime);
  crack.stop(startTime + 0.05);

  // Crisp bottom snare wires
  triggerFilteredNoise(
    ctx,
    dest,
    startTime,
    tight ? 0.095 : 0.16,
    'bandpass',
    3100,
    1.15,
    0.45 * velocity,
    0.001,
    1800,
  );
  triggerFilteredNoise(
    ctx,
    dest,
    startTime,
    tight ? 0.06 : 0.1,
    'highpass',
    5200,
    0.7,
    0.22 * velocity,
    0.001,
  );
}

function triggerTomHit(
  ctx: AudioContext,
  dest: AudioNode,
  startTime: number,
  velocity = 1,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(148, startTime);
  osc.frequency.exponentialRampToValueAtTime(64, startTime + 0.16);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(0.62 * velocity, startTime + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(startTime);
  osc.stop(startTime + 0.26);

  // Soft stick attack
  triggerFilteredNoise(ctx, dest, startTime, 0.032, 'bandpass', 950, 1.5, 0.2 * velocity, 0.001);
}

function triggerCrashCymbal(
  ctx: AudioContext,
  dest: AudioNode,
  startTime: number,
  duration = 0.9,
  velocity = 0.75,
): void {
  // Metallic inharmonic cymbal shimmer partials
  const ratios = [312, 419, 548, 711, 889, 1143];
  const metalBus = ctx.createGain();
  const metalFilter = ctx.createBiquadFilter();
  metalFilter.type = 'highpass';
  metalFilter.frequency.setValueAtTime(4200, startTime);
  metalBus.gain.setValueAtTime(0.0001, startTime);
  metalBus.gain.linearRampToValueAtTime(0.11 * velocity, startTime + 0.004);
  metalBus.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.85);
  metalBus.connect(metalFilter);
  metalFilter.connect(dest);

  for (const freq of ratios) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq * 6, startTime);
    osc.connect(metalBus);
    osc.start(startTime);
    osc.stop(startTime + duration);
  }

  // Sizzling bronze wash
  triggerFilteredNoise(
    ctx,
    dest,
    startTime,
    duration,
    'highpass',
    4800,
    0.55,
    0.34 * velocity,
    0.003,
    6800,
  );
  triggerFilteredNoise(
    ctx,
    dest,
    startTime,
    duration * 0.5,
    'bandpass',
    8200,
    0.85,
    0.2 * velocity,
    0.002,
  );
}

function triggerAirhornBlast(
  ctx: AudioContext,
  dest: AudioNode,
  startTime: number,
  duration: number,
  velocity = 1,
): void {
  // Classic 3-reed compressed stadium horn triad (Bb4 / F5 / Bb5-ish detuned)
  const voices = [
    { freq: 448, detune: -11, gain: 0.24 },
    { freq: 454, detune: 8, gain: 0.24 },
    { freq: 562, detune: -7, gain: 0.16 },
    { freq: 672, detune: 6, gain: 0.18 },
    { freq: 896, detune: -14, gain: 0.11 },
  ];

  const shaper = ctx.createWaveShaper();
  shaper.curve = getSoftClipCurve(3.6);
  shaper.oversample = '2x';

  const hornFilter = ctx.createBiquadFilter();
  hornFilter.type = 'bandpass';
  hornFilter.frequency.setValueAtTime(1650, startTime);
  hornFilter.frequency.exponentialRampToValueAtTime(2450, startTime + 0.035);
  hornFilter.frequency.exponentialRampToValueAtTime(1950, startTime + duration);
  hornFilter.Q.setValueAtTime(0.85, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(0.55 * velocity, startTime + 0.014);
  env.gain.setValueAtTime(0.52 * velocity, startTime + Math.max(0.02, duration - 0.045));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  shaper.connect(hornFilter);
  hornFilter.connect(env);
  env.connect(dest);

  for (const v of voices) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    // Quick pitch scoop at attack for real pneumatic horn feel
    osc.frequency.setValueAtTime(v.freq * 0.96, startTime);
    osc.frequency.exponentialRampToValueAtTime(v.freq, startTime + 0.022);
    osc.frequency.setValueAtTime(v.freq, startTime + Math.max(0.025, duration - 0.06));
    osc.frequency.exponentialRampToValueAtTime(v.freq * 0.985, startTime + duration);
    osc.detune.setValueAtTime(v.detune, startTime);
    g.gain.setValueAtTime(v.gain, startTime);
    osc.connect(g);
    g.connect(shaper);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  // Pneumatic air hiss transient
  triggerFilteredNoise(ctx, dest, startTime, Math.min(duration, 0.09), 'bandpass', 2600, 1.2, 0.14 * velocity, 0.004);
}

function triggerBrassNote(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startTime: number,
  duration: number,
  velocity = 0.22,
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.max(450, freq * 2.2), startTime);
  filter.frequency.exponentialRampToValueAtTime(Math.min(6200, freq * 6.5), startTime + 0.045);
  filter.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 2.8), startTime + duration);
  filter.Q.setValueAtTime(1.1, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(velocity, startTime + 0.018);
  env.gain.setValueAtTime(velocity * 0.85, startTime + Math.max(0.03, duration * 0.65));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  filter.connect(env);
  env.connect(dest);

  for (const detune of [-7, 0, 7]) {
    const osc = ctx.createOscillator();
    osc.type = detune === 0 ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(freq, startTime);
    osc.detune.setValueAtTime(detune, startTime);
    const g = ctx.createGain();
    g.gain.setValueAtTime(detune === 0 ? 0.55 : 0.35, startTime);
    osc.connect(g);
    g.connect(filter);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.04);
  }
}

function triggerGlassBell(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startTime: number,
  duration: number,
  velocity = 0.22,
): void {
  // Fundamental + clean harmonic + slight glassy inharmonic shimmer
  const partials = [
    { ratio: 1, gain: 0.65, decay: 1.0 },
    { ratio: 2, gain: 0.22, decay: 0.62 },
    { ratio: 3.01, gain: 0.12, decay: 0.42 },
    { ratio: 4.18, gain: 0.06, decay: 0.28 },
  ];

  for (const p of partials) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * p.ratio, startTime);
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(velocity * p.gain, startTime + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * p.decay);
    osc.connect(g);
    g.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }
}

export function playBuiltInSfx(id: string): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.01;
  const bus = createMasterBus(ctx, 0.85);

  switch (id) {
    case 'rimshot': {
      // Iconic comedy "Ba-Dum-Tss!" snare -> floor tom -> sizzling crash
      triggerSnareHit(ctx, bus, now, 0.95, true);
      triggerTomHit(ctx, bus, now + 0.19, 1.05);
      triggerCrashCymbal(ctx, bus, now + 0.40, 0.95, 0.78);
      break;
    }

    case 'airhorn': {
      // Authentic stadium triple-blast "BWAA-BWAA-BWAAAAA!"
      triggerAirhornBlast(ctx, bus, now, 0.13, 0.9);
      triggerAirhornBlast(ctx, bus, now + 0.17, 0.13, 0.92);
      triggerAirhornBlast(ctx, bus, now + 0.34, 0.68, 1.0);
      break;
    }

    case 'victory': {
      // Triumphant brass game fanfare (da-da-da-DAAA!) + sparkling bell chord
      triggerBrassNote(ctx, bus, 523.25, now, 0.13, 0.24); // C5
      triggerBrassNote(ctx, bus, 523.25, now + 0.13, 0.13, 0.25); // C5
      triggerBrassNote(ctx, bus, 523.25, now + 0.26, 0.13, 0.26); // C5
      triggerBrassNote(ctx, bus, 523.25, now + 0.39, 0.30, 0.28); // C5
      triggerBrassNote(ctx, bus, 415.30, now + 0.68, 0.28, 0.27); // Ab4
      triggerBrassNote(ctx, bus, 466.16, now + 0.95, 0.28, 0.28); // Bb4
      // Final triumph C major chord with bass & sparkle bells
      triggerBrassNote(ctx, bus, 261.63, now + 1.22, 0.92, 0.26); // C4
      triggerBrassNote(ctx, bus, 392.00, now + 1.22, 0.92, 0.20); // G4
      triggerBrassNote(ctx, bus, 523.25, now + 1.22, 0.95, 0.29); // C5
      triggerBrassNote(ctx, bus, 659.25, now + 1.24, 0.90, 0.18); // E5
      triggerGlassBell(ctx, bus, 1046.5, now + 1.24, 1.05, 0.16);
      triggerGlassBell(ctx, bus, 1567.98, now + 1.32, 0.85, 0.10);
      break;
    }

    case 'buzzer': {
      // Harsh electromechanical game-show double-buzz ("ERRR-ERRR!")
      const buzzOnce = (start: number, dur: number) => {
        const shaper = ctx.createWaveShaper();
        shaper.curve = getSoftClipCurve(4.2);

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(640, start);
        bp.Q.setValueAtTime(0.95, start);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.55, start + 0.006);
        gain.gain.setValueAtTime(0.52, start + dur - 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        // Mechanical reed amplitude flutter (~38Hz)
        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.type = 'square';
        lfo.frequency.setValueAtTime(38, start);
        lfoDepth.gain.setValueAtTime(0.16, start);
        lfo.connect(lfoDepth);
        lfoDepth.connect(gain.gain);
        lfo.start(start);
        lfo.stop(start + dur + 0.02);

        shaper.connect(bp);
        bp.connect(gain);
        gain.connect(bus);

        for (const f of [96, 121, 147, 192]) {
          const osc = ctx.createOscillator();
          osc.type = f % 2 === 0 ? 'sawtooth' : 'square';
          osc.frequency.setValueAtTime(f, start);
          osc.frequency.exponentialRampToValueAtTime(f * 0.94, start + dur);
          const og = ctx.createGain();
          og.gain.setValueAtTime(0.24, start);
          osc.connect(og);
          og.connect(shaper);
          osc.start(start);
          osc.stop(start + dur + 0.02);
        }
      };

      buzzOnce(now, 0.25);
      buzzOnce(now + 0.30, 0.38);
      break;
    }

    case 'shutter': {
      // Realistic mechanical DSLR mirror-slap + dual shutter curtain click
      // 1. Mirror flip up & first curtain
      triggerFilteredNoise(ctx, bus, now, 0.024, 'bandpass', 2800, 2.2, 0.85, 0.0005, 1600);
      triggerFilteredNoise(ctx, bus, now + 0.002, 0.015, 'highpass', 5800, 1.0, 0.55, 0.0005);
      const body1 = ctx.createOscillator();
      const body1Gain = ctx.createGain();
      body1.type = 'triangle';
      body1.frequency.setValueAtTime(420, now);
      body1.frequency.exponentialRampToValueAtTime(115, now + 0.028);
      body1Gain.gain.setValueAtTime(0.45, now);
      body1Gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
      body1.connect(body1Gain);
      body1Gain.connect(bus);
      body1.start(now);
      body1.stop(now + 0.036);

      // 2. Crisp mechanical aperture pin micro-tick
      triggerFilteredNoise(ctx, bus, now + 0.048, 0.012, 'bandpass', 4600, 3.0, 0.48, 0.0005);

      // 3. Second curtain & mirror return thump
      triggerFilteredNoise(ctx, bus, now + 0.088, 0.028, 'bandpass', 2200, 1.9, 0.72, 0.0005, 1100);
      triggerFilteredNoise(ctx, bus, now + 0.090, 0.016, 'highpass', 4800, 1.1, 0.40, 0.0005);
      const body2 = ctx.createOscillator();
      const body2Gain = ctx.createGain();
      body2.type = 'sine';
      body2.frequency.setValueAtTime(280, now + 0.088);
      body2.frequency.exponentialRampToValueAtTime(88, now + 0.12);
      body2Gain.gain.setValueAtTime(0.32, now + 0.088);
      body2Gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
      body2.connect(body2Gain);
      body2Gain.connect(bus);
      body2.start(now + 0.088);
      body2.stop(now + 0.13);
      break;
    }

    case 'drumroll': {
      // Accelerating concert snare drumroll crescendo culminating in bass + crash!
      const totalHits = 28;
      let t = now;
      for (let i = 0; i < totalHits; i += 1) {
        const progress = i / (totalHits - 1);
        const vel = 0.24 + progress * progress * 0.72;
        const accent = i % 2 === 0 ? 1.0 : 0.78;
        triggerSnareHit(ctx, bus, t, vel * accent, true);
        t += 0.068 - progress * 0.032;
      }
      // Climax rim accent + crash cymbal + low kick punch
      triggerSnareHit(ctx, bus, t + 0.02, 1.05, false);
      triggerCrashCymbal(ctx, bus, t + 0.02, 1.05, 0.85);
      const kick = ctx.createOscillator();
      const kickGain = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(135, t + 0.02);
      kick.frequency.exponentialRampToValueAtTime(42, t + 0.22);
      kickGain.gain.setValueAtTime(0.65, t + 0.02);
      kickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      kick.connect(kickGain);
      kickGain.connect(bus);
      kick.start(t + 0.02);
      kick.stop(t + 0.28);
      break;
    }

    case 'chime':
    default: {
      // Warm glassy notification chime (E5 -> B5 -> E6 + soft shimmer echo)
      triggerGlassBell(ctx, bus, 659.25, now, 0.65, 0.28);
      triggerGlassBell(ctx, bus, 987.77, now + 0.11, 0.78, 0.24);
      triggerGlassBell(ctx, bus, 1318.51, now + 0.22, 0.95, 0.20);
      // Soft echo tail
      triggerGlassBell(ctx, bus, 987.77, now + 0.44, 0.55, 0.07);
      triggerGlassBell(ctx, bus, 1318.51, now + 0.54, 0.65, 0.06);
      break;
    }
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
