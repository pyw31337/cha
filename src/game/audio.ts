import { getSettings, subscribeSettings, type Settings } from "@/game/settings";

let ctx: AudioContext | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let bgmTimer = 0;
let step = 0;
let nextAt = 0;
let drive = 0;
let hot = false;

let bodyOsc: OscillatorNode | null = null;
let edgeOsc: OscillatorNode | null = null;
let bodyGain: GainNode | null = null;
let edgeGain: GainNode | null = null;
let exhaust: AudioBufferSourceNode | null = null;
let exhaustFilter: BiquadFilterNode | null = null;
let exhaustGain: GainNode | null = null;
let bodyFilter: BiquadFilterNode | null = null;
let lastSpeed = 0;
let lastPop = 0;

const BASS = [55, 55, 0, 82.4, 55, 0, 73.4, 55, 49, 49, 0, 73.4, 41.2, 0, 49, 55];
const LEAD = [659, 0, 784, 880, 0, 1046, 880, 784, 659, 0, 587, 659, 784, 0, 880, 659];
const KICK = [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0];
const SNARE = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0];

function ensure() {
  if (typeof window === "undefined") return;
  if (!ctx) {
    ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 16;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master.connect(comp);
    comp.connect(ctx.destination);
    sfxBus = ctx.createGain();
    bgmBus = ctx.createGain();
    sfxBus.connect(master);
    bgmBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    applyMix(getSettings());
    subscribeSettings(applyMix);
  }
  if (ctx.state === "suspended") void ctx.resume();
}

function applyMix(settings: Settings) {
  if (sfxBus) sfxBus.gain.value = settings.sfx ? settings.sfxVol : 0;
  if (bgmBus) bgmBus.gain.value = settings.bgm ? settings.bgmVol * 0.7 : 0;
}

function sfxOn() {
  return Boolean(ctx && sfxBus && getSettings().sfx);
}

function tone(
  bus: GainNode,
  freq: number,
  dur: number,
  type: OscillatorType,
  gain: number,
  when: number,
  slide = 0,
) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(30, freq), when);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), when + dur);
  amp.gain.setValueAtTime(gain, when);
  amp.gain.exponentialRampToValueAtTime(0.001, when + dur);
  osc.connect(amp);
  amp.connect(bus);
  osc.start(when);
  osc.stop(when + dur + 0.02);
}

function noise(
  bus: GainNode,
  dur: number,
  gain: number,
  when: number,
  freq: number,
  type: BiquadFilterType = "bandpass",
  q = 0.8,
) {
  if (!ctx || !noiseBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, when);
  filter.Q.value = q;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, when);
  amp.gain.exponentialRampToValueAtTime(0.001, when + dur);
  src.connect(filter);
  filter.connect(amp);
  amp.connect(bus);
  src.start(when);
  src.stop(when + dur);
}

function kick(when: number) {
  if (!ctx || !bgmBus) return;
  tone(bgmBus, 150, 0.12, "sine", 0.22, when, -105);
  noise(bgmBus, 0.04, 0.05, when, 180, "lowpass", 1);
}

function snare(when: number) {
  if (!bgmBus) return;
  noise(bgmBus, 0.12, 0.07, when, 1800, "highpass", 0.7);
  tone(bgmBus, 196, 0.08, "triangle", 0.04, when, -40);
}

function hat(when: number, open: boolean) {
  if (!bgmBus) return;
  noise(bgmBus, open ? 0.09 : 0.035, open ? 0.035 : 0.02, when, 8000, "highpass", 0.6);
}

export function unlockAudio() {
  ensure();
  startBgm();
}

export function blip(freq: number, dur = 0.08, type: OscillatorType = "square", gain = 0.04) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  tone(sfxBus, freq, dur, type, gain, ctx.currentTime);
}

export function playJump() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 240, 0.16, "square", 0.045, now, 320);
  noise(sfxBus, 0.18, 0.04, now, 600, "highpass", 0.5);
}

export function playTurbo() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 90, 0.45, "sawtooth", 0.07, now, 520);
  noise(sfxBus, 0.4, 0.08, now, 400, "bandpass", 0.6);
  noise(sfxBus, 0.12, 0.06, now + 0.28, 1400, "highpass", 0.4);
}

export function playCrash() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 90, 0.28, "sine", 0.12, now, -55);
  noise(sfxBus, 0.34, 0.16, now, 280, "lowpass", 0.7);
  noise(sfxBus, 0.16, 0.07, now, 2200, "bandpass", 1.4);
  tone(sfxBus, 340, 0.09, "square", 0.04, now, -180);
  tone(sfxBus, 510, 0.07, "square", 0.03, now + 0.02, -200);
}

export function playCoin() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 880, 0.07, "square", 0.04, now);
  tone(sfxBus, 1320, 0.1, "square", 0.035, now + 0.06);
}

export function playFuel() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 520, 0.08, "triangle", 0.04, now, 180);
}

export function playBoost() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 160, 0.2, "sawtooth", 0.05, now, 240);
  noise(sfxBus, 0.16, 0.04, now, 900, "bandpass", 0.8);
}

export function playStripe() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  tone(sfxBus, 660, 0.06, "square", 0.035, ctx!.currentTime, 200);
}

export function playCheckpoint() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 523, 0.1, "square", 0.04, now);
  tone(sfxBus, 659, 0.1, "square", 0.04, now + 0.09);
  tone(sfxBus, 784, 0.16, "square", 0.045, now + 0.18);
}

export function playPass() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  tone(sfxBus, 740, 0.05, "square", 0.03, ctx.currentTime, 180);
}

export function playSkid() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  noise(sfxBus, 0.28, 0.06, ctx.currentTime, 900, "bandpass", 2);
}

export function playTire() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  noise(sfxBus, 0.09, 0.035, ctx.currentTime, 1400, "bandpass", 1.6);
}

let musicHeat = 0;

export function setHeat(combo: number) {
  musicHeat = combo >= 4 ? 3 : combo >= 3 ? 2 : combo >= 2 ? 1 : 0;
}

export function playCombo(n: number) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  const stab = (notes: number[], gap: number, gain = 0.05) => {
    notes.forEach((freq, i) => tone(sfxBus!, freq, 0.1, "square", gain, now + i * gap));
  };
  if (n <= 1) {
    tone(sfxBus, 660, 0.08, "square", 0.04, now, 90);
    return;
  }
  if (n === 2) {
    stab([523, 659, 784], 0.09);
    return;
  }
  if (n === 3) {
    stab([392, 523, 659, 784], 0.08);
    noise(sfxBus, 0.22, 0.045, now, 1800, "highpass", 0.5);
    return;
  }
  const notes = n === 4 ? [523, 659, 784, 1046, 784] : [659, 784, 1046, 1318, 1568];
  stab(notes, 0.07, 0.048);
  noise(sfxBus, 0.3, 0.06, now, 2400, "highpass", 0.4);
  tone(sfxBus, 110, 0.28, "sawtooth", 0.04, now, 70);
}

function stepDur() {
  return 0.168 - drive * 0.038 - musicHeat * 0.01;
}

function scheduleStep(when: number, index: number) {
  if (!ctx || !bgmBus || !getSettings().bgm) return;
  const i = index % 16;
  if (KICK[i]) kick(when);
  if (SNARE[i]) snare(when);
  hat(when, i % 4 === 2 || musicHeat > 0);
  const bass = BASS[i];
  if (bass) tone(bgmBus, bass, 0.12, "square", 0.07 + musicHeat * 0.012, when);
  if (musicHeat >= 2 && bass && i % 2 === 0) tone(bgmBus, bass * 2, 0.08, "sawtooth", 0.03, when);
  const lead = LEAD[i];
  if (lead) tone(bgmBus, lead, 0.1, "square", 0.02 + drive * 0.012 + musicHeat * 0.008, when);
  if ((drive > 0.45 || musicHeat >= 1) && lead) {
    tone(bgmBus, lead * (musicHeat >= 3 ? 2 : 0.5), 0.1, "square", 0.014, when);
  }
  if (musicHeat >= 3 && i % 4 === 0) tone(bgmBus, 1174, 0.08, "square", 0.02, when);
}

function tickBgm() {
  if (!ctx) return;
  if (nextAt === 0) nextAt = ctx.currentTime + 0.05;
  while (nextAt < ctx.currentTime + 0.25) {
    scheduleStep(nextAt, step);
    step += 1;
    nextAt += stepDur();
  }
  bgmTimer = window.setTimeout(tickBgm, 60);
}

export function startBgm() {
  ensure();
  if (bgmTimer) return;
  tickBgm();
}

function popExhaust(now: number) {
  if (!sfxBus || now - lastPop < 0.16) return;
  lastPop = now;
  noise(sfxBus, 0.07, 0.05, now, 180 + Math.random() * 80, "lowpass", 0.6);
  tone(sfxBus, 70 + Math.random() * 30, 0.05, "square", 0.03, now, -30);
}

export function setEngine(speed: number, on: boolean, fired = false) {
  if (!ctx || !sfxBus) return;
  drive = Math.max(0, Math.min(1, speed / 56));
  hot = fired;
  if (!on || !getSettings().sfx) {
    if (bodyGain) bodyGain.gain.value = 0;
    if (edgeGain) edgeGain.gain.value = 0;
    if (exhaustGain) exhaustGain.gain.value = 0;
    return;
  }
  if (!bodyOsc || !bodyGain || !edgeOsc || !edgeGain || !exhaustGain || !bodyFilter) {
    bodyOsc = ctx.createOscillator();
    bodyOsc.type = "sawtooth";
    edgeOsc = ctx.createOscillator();
    edgeOsc.type = "square";
    edgeOsc.detune.value = 8;
    bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = "lowpass";
    bodyGain = ctx.createGain();
    edgeGain = ctx.createGain();
    exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = "lowpass";
    exhaustGain = ctx.createGain();
    bodyOsc.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    edgeOsc.connect(edgeGain);
    bodyGain.connect(sfxBus);
    edgeGain.connect(sfxBus);
    exhaust = ctx.createBufferSource();
    exhaust.buffer = noiseBuf;
    exhaust.loop = true;
    exhaust.connect(exhaustFilter);
    exhaustFilter.connect(exhaustGain);
    exhaustGain.connect(sfxBus);
    bodyOsc.start();
    edgeOsc.start();
    exhaust.start();
  }
  const now = ctx.currentTime;
  const rpm = 46 + speed * 2.15 + (fired ? 28 : 0);
  bodyOsc.frequency.setTargetAtTime(rpm, now, 0.05);
  edgeOsc.frequency.setTargetAtTime(rpm * 2, now, 0.05);
  bodyFilter.frequency.setTargetAtTime(220 + speed * 16 + (fired ? 500 : 0), now, 0.08);
  if (exhaustFilter) exhaustFilter.frequency.setTargetAtTime(140 + speed * 9, now, 0.1);
  bodyGain.gain.setTargetAtTime(0.018 + drive * 0.012, now, 0.05);
  edgeGain.gain.setTargetAtTime(0.004 + drive * 0.004, now, 0.05);
  exhaustGain.gain.setTargetAtTime(0.012 + drive * 0.02 + (fired ? 0.02 : 0), now, 0.08);
  if (lastSpeed - speed > 6 || (fired && Math.random() < 0.04)) popExhaust(now);
  lastSpeed = speed;
}
