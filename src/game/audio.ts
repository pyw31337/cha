import { getSettings, subscribeSettings, type Settings } from "@/game/settings";

let ctx: AudioContext | null = null;
let engine: OscillatorNode | null = null;
let engineGain: GainNode | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let bgmTimer = 0;
let step = 0;

const BASS = [110, 110, 146.83, 130.81, 98, 98, 87.31, 82.41];
const LEAD = [440, 523.25, 659.25, 587.33, 493.88, 440, 392, 349.23];

function ensure() {
  if (typeof window === "undefined") return;
  if (!ctx) {
    ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    bgmBus = ctx.createGain();
    sfxBus.connect(master);
    bgmBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    applyMix(getSettings());
    subscribeSettings(applyMix);
  }
  if (ctx.state === "suspended") void ctx.resume();
}

function applyMix(settings: Settings) {
  if (sfxBus) sfxBus.gain.value = settings.sfx ? settings.sfxVol : 0;
  if (bgmBus) bgmBus.gain.value = settings.bgm ? settings.bgmVol * 0.55 : 0;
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
  osc.frequency.setValueAtTime(freq, when);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), when + dur);
  amp.gain.setValueAtTime(gain, when);
  amp.gain.exponentialRampToValueAtTime(0.001, when + dur);
  osc.connect(amp);
  amp.connect(bus);
  osc.start(when);
  osc.stop(when + dur + 0.02);
}

function noiseHit(bus: GainNode, dur: number, gain: number, when: number, freq: number) {
  if (!ctx || !noiseBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, when);
  amp.gain.exponentialRampToValueAtTime(0.001, when + dur);
  src.connect(filter);
  filter.connect(amp);
  amp.connect(bus);
  src.start(when);
  src.stop(when + dur);
}

export function unlockAudio() {
  ensure();
  startBgm();
}

export function blip(freq: number, dur = 0.08, type: OscillatorType = "square", gain = 0.04) {
  if (!ctx || !sfxBus || !getSettings().sfx) return;
  tone(sfxBus, freq, dur, type, gain, ctx.currentTime);
}

export function playJump() {
  if (!ctx || !sfxBus || !getSettings().sfx) return;
  const now = ctx.currentTime;
  tone(sfxBus, 220, 0.18, "square", 0.05, now, 280);
}

export function playTurbo() {
  if (!ctx || !sfxBus || !getSettings().sfx) return;
  const now = ctx.currentTime;
  tone(sfxBus, 180, 0.28, "sawtooth", 0.06, now, 420);
  noiseHit(sfxBus, 0.22, 0.05, now, 900);
}

export function playCrash() {
  if (!ctx || !sfxBus || !getSettings().sfx) return;
  const now = ctx.currentTime;
  noiseHit(sfxBus, 0.3, 0.08, now, 240);
  tone(sfxBus, 90, 0.22, "sawtooth", 0.05, now, -50);
}

function tickBgm() {
  if (!ctx || !bgmBus) return;
  if (getSettings().bgm) {
    const now = ctx.currentTime;
    const i = step % 8;
    tone(bgmBus, BASS[i], 0.24, "triangle", 0.07, now);
    if (step % 2 === 0) tone(bgmBus, LEAD[i], 0.16, "square", 0.018, now);
    if (step % 4 === 0) noiseHit(bgmBus, 0.08, 0.05, now, 90);
    if (step % 4 === 2) noiseHit(bgmBus, 0.05, 0.03, now, 1600);
    step += 1;
  }
  bgmTimer = window.setTimeout(tickBgm, 280);
}

export function startBgm() {
  ensure();
  if (bgmTimer) return;
  tickBgm();
}

export function setEngine(speed: number, on: boolean) {
  if (!ctx || !sfxBus) return;
  if (!on || !getSettings().sfx) {
    if (engineGain) engineGain.gain.value = 0;
    return;
  }
  if (!engine || !engineGain) {
    engine = ctx.createOscillator();
    engine.type = "sawtooth";
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    engine.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(sfxBus);
    engine.start();
  }
  engine.frequency.value = 42 + speed * 1.35;
  engineGain.gain.value = 0.012;
}
