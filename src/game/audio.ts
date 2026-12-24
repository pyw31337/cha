import { getSettings, subscribeSettings, type Settings } from "@/game/settings";
import { pub } from "@/game/publicUrl";

/* ------------------------------------------------------------------ */
/* Voice (Seojun cheer) — pre-recorded mp3 first, speech fallback      */
/* ------------------------------------------------------------------ */

export type VoiceKind = "combo1" | "combo2" | "combo3" | "combo4" | "combo5" | "combo6" | "combo7" | "cp" | "turbo";

/**
 * File name contract for the generated voice clips (public/audio/):
 * voice-1-seojun.mp3   "박서준!"
 * voice-2-well.mp3     "박서준 잘한다!"
 * voice-3-chachacha.mp3 "박서준 차차차!"
 * voice-4-giga.mp3     "박서준 기가차!"
 * voice-5-giddong.mp3  "박서준 기똥차!"
 * voice-6-daedan.mp3   "박서준 대단차!"
 * voice-7-legend.mp3   "박서준 전설차!"
 * voice-cp-best.mp3    "박서준 최고!"
 * voice-turbo-go.mp3   "가자 박서준!"
 */
export const VOICE_SPEC: Record<VoiceKind, { file: string; text: string; priority: number }> = {
  combo1: { file: "audio/voice-1-seojun.mp3", text: "박서준!", priority: 1 },
  combo2: { file: "audio/voice-2-well.mp3", text: "박서준 잘한다!", priority: 2 },
  combo3: { file: "audio/voice-3-chachacha.mp3", text: "박서준 차차차!", priority: 3 },
  combo4: { file: "audio/voice-4-giga.mp3", text: "박서준 기가차!", priority: 4 },
  combo5: { file: "audio/voice-5-giddong.mp3", text: "박서준 기똥차!", priority: 5 },
  combo6: { file: "audio/voice-6-daedan.mp3", text: "박서준 대단차!", priority: 6 },
  combo7: { file: "audio/voice-7-legend.mp3", text: "박서준 전설차!", priority: 7 },
  cp: { file: "audio/voice-cp-best.mp3", text: "박서준 최고!", priority: 8 },
  turbo: { file: "audio/voice-turbo-go.mp3", text: "가자 박서준!", priority: 7 },
};

const VOICE_COOLDOWN = 0.65;
const voiceBuffers = new Map<VoiceKind, AudioBuffer>();
const voiceLoading = new Set<VoiceKind>();
const voiceMissing = new Set<VoiceKind>();
let voicesPreloaded = false;
let activeVoiceSource: AudioBufferSourceNode | null = null;
let activeVoicePriority = 0;
let activeVoiceUntil = 0;
let lastVoiceAt = -10;
const voiceHistory: string[] = [];

/** Recent voice events (kind:text) — used by automated checks. */
export function getVoiceLog() {
  return voiceHistory.slice();
}

function nowSec() {
  return (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
}

function voiceAllowed() {
  const settings = getSettings();
  return settings.voice && !settings.muted;
}

function stopActiveVoice() {
  if (activeVoiceSource) {
    try {
      activeVoiceSource.onended = null;
      activeVoiceSource.stop();
    } catch {
      /* already stopped */
    }
    activeVoiceSource = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  activeVoicePriority = 0;
  activeVoiceUntil = 0;
}

export function preloadVoices() {
  if (voicesPreloaded || typeof window === "undefined") return;
  voicesPreloaded = true;
  void ensure().then(() => {
    if (!ctx) return;
    (Object.keys(VOICE_SPEC) as VoiceKind[]).forEach((kind) => {
      if (voiceBuffers.has(kind) || voiceLoading.has(kind) || voiceMissing.has(kind)) return;
      voiceLoading.add(kind);
      fetch(pub(`/${VOICE_SPEC[kind].file}`))
        .then((res) => {
          if (!res.ok) throw new Error(`voice ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => ctx!.decodeAudioData(data))
        .then((buffer) => {
          voiceBuffers.set(kind, buffer);
        })
        .catch(() => {
          voiceMissing.add(kind);
        })
        .finally(() => {
          voiceLoading.delete(kind);
        });
    });
  });
}

function speechFallback(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const synth = window.speechSynthesis;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "ko-KR";
    utter.pitch = 1.18;
    utter.rate = 1.18;
    utter.volume = Math.max(0, Math.min(1, getSettings().voiceVol));
    synth.cancel();
    synth.speak(utter);
    const guessMs = 500 + text.length * 110;
    activeVoiceUntil = nowSec() + guessMs / 1000;
  } catch {
    /* no speech available */
  }
}

/**
 * Play a Seojun cheer voice line.
 * - higher priority lines (higher combo / checkpoint) interrupt the current one
 * - lower/equal priority lines respect a 0.65s cooldown and never overlap
 * - mp3 from public/audio when present, speechSynthesis ko-KR otherwise
 */
export function playVoice(kind: VoiceKind) {
  if (!voiceAllowed()) return;
  const spec = VOICE_SPEC[kind];
  const now = nowSec();
  const canInterrupt = spec.priority > activeVoicePriority;
  if (!canInterrupt) {
    if (now - lastVoiceAt < VOICE_COOLDOWN) return;
    if (now < activeVoiceUntil) return;
  }
  if (activeVoiceSource) {
    try {
      activeVoiceSource.onended = null;
      activeVoiceSource.stop();
    } catch {
      /* ignore */
    }
    activeVoiceSource = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  lastVoiceAt = now;
  activeVoicePriority = spec.priority;
  activeVoiceUntil = now + 0.35;
  voiceHistory.push(`${kind}:${spec.text}`);
  if (voiceHistory.length > 30) voiceHistory.shift();

  const buffer = voiceBuffers.get(kind);
  if (buffer && ctx && voiceBus) {
    if (ctx.state === "suspended") void ctx.resume();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1.04;
    source.connect(voiceBus);
    source.onended = () => {
      if (activeVoiceSource === source) {
        activeVoiceSource = null;
        activeVoicePriority = 0;
        activeVoiceUntil = 0;
      }
    };
    activeVoiceSource = source;
    activeVoiceUntil = now + Math.max(0.3, buffer.duration / 1.04);
    try {
      source.start();
    } catch {
      activeVoiceSource = null;
      speechFallback(spec.text);
    }
    return;
  }

  // Not decoded yet: kick off loading once audio context is available.
  if (!voiceMissing.has(kind)) preloadVoices();
  speechFallback(spec.text);
}

/* ------------------------------------------------------------------ */
/* Audio graph                                                         */
/* ------------------------------------------------------------------ */

let ctx: AudioContext | null = null;
let ctxPromise: Promise<void> | null = null;
let masterBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let voiceBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let bgmTimer = 0;
let step = 0;
let nextAt = 0;
let drive = 0;
let hot = false;
let musicTheme = 0;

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
const THEME_PITCH = [1, 0.944, 1.122];

function ensure(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (!ctx) {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return Promise.resolve();
    ctx = new AudioCtor();
    masterBus = ctx.createGain();
    masterBus.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 16;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    masterBus.connect(comp);
    comp.connect(ctx.destination);
    sfxBus = ctx.createGain();
    bgmBus = ctx.createGain();
    voiceBus = ctx.createGain();
    sfxBus.connect(masterBus);
    bgmBus.connect(masterBus);
    voiceBus.connect(masterBus);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    applyMix(getSettings());
    subscribeSettings(applyMix);
  }
  if (ctx.state === "suspended") {
    ctxPromise = ctx.resume().catch(() => undefined);
  } else {
    ctxPromise = null;
  }
  return ctxPromise ?? Promise.resolve();
}

function applyMix(settings: Settings) {
  if (masterBus) masterBus.gain.value = settings.muted ? 0 : 0.9;
  if (sfxBus) sfxBus.gain.value = settings.sfx ? settings.sfxVol : 0;
  if (bgmBus) bgmBus.gain.value = settings.bgm ? settings.bgmVol * 0.7 : 0;
  if (voiceBus) voiceBus.gain.value = settings.voice ? settings.voiceVol : 0;
  if (!settings.voice || settings.muted) {
    stopActiveVoice();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }
}

function sfxOn() {
  return Boolean(ctx && sfxBus && getSettings().sfx && !getSettings().muted);
}

function tone(bus: GainNode, freq: number, dur: number, type: OscillatorType, gain: number, when: number, slide = 0) {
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
  void ensure();
  preloadVoices();
  startBgm();
}

export function blip(freq: number, dur = 0.08, type: OscillatorType = "square", gain = 0.04) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  tone(sfxBus, freq, dur, type, gain, ctx.currentTime);
}

/* ------------------------------------------------------------------ */
/* Sound effects                                                       */
/* ------------------------------------------------------------------ */

export function playStart() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  [392, 523, 659, 784].forEach((f, i) => tone(sfxBus!, f, 0.12, "square", 0.05, now + i * 0.07));
  noise(sfxBus, 0.3, 0.05, now + 0.22, 1200, "highpass", 0.5);
}

export function playJump() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 240, 0.18, "square", 0.05, now, 420);
  noise(sfxBus, 0.2, 0.04, now, 700, "highpass", 0.5);
}

export function playLand() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 110, 0.16, "sine", 0.1, now, -55);
  noise(sfxBus, 0.14, 0.07, now, 260, "lowpass", 0.7);
}

export function playSmash() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 80, 0.3, "sawtooth", 0.1, now, -40);
  noise(sfxBus, 0.26, 0.14, now, 520, "bandpass", 0.6);
  noise(sfxBus, 0.12, 0.06, now + 0.04, 2400, "highpass", 0.6);
  tone(sfxBus, 880, 0.1, "triangle", 0.04, now + 0.08, 420);
}

export function playTurbo() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 90, 0.5, "sawtooth", 0.075, now, 560);
  noise(sfxBus, 0.45, 0.085, now, 400, "bandpass", 0.6);
  noise(sfxBus, 0.14, 0.06, now + 0.3, 1500, "highpass", 0.4);
  tone(sfxBus, 660, 0.1, "square", 0.035, now + 0.05, 440);
}

export function playCrash() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 90, 0.3, "sine", 0.12, now, -55);
  noise(sfxBus, 0.36, 0.16, now, 280, "lowpass", 0.7);
  noise(sfxBus, 0.16, 0.07, now, 2200, "bandpass", 1.4);
  tone(sfxBus, 340, 0.09, "square", 0.04, now, -180);
  tone(sfxBus, 510, 0.07, "square", 0.03, now + 0.02, -200);
}

export function playCoin() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 1046, 0.06, "triangle", 0.05, now);
  tone(sfxBus, 1568, 0.11, "triangle", 0.045, now + 0.055);
  tone(sfxBus, 2093, 0.08, "square", 0.015, now + 0.06);
}

export function playFuel() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 520, 0.09, "triangle", 0.045, now, 220);
  tone(sfxBus, 780, 0.12, "triangle", 0.04, now + 0.08, 160);
}

export function playBoost() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 160, 0.22, "sawtooth", 0.055, now, 260);
  noise(sfxBus, 0.18, 0.045, now, 900, "bandpass", 0.8);
  tone(sfxBus, 880, 0.08, "square", 0.03, now + 0.05, 660);
}

export function playStripe() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  tone(sfxBus, 620, 0.08, "square", 0.04, ctx.currentTime, 320);
}

export function playLane() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  noise(sfxBus, 0.14, 0.045, now, 1700, "bandpass", 1.2);
  tone(sfxBus, 300, 0.08, "triangle", 0.025, now, 160);
}

export function playCheckpoint() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  const notes = [523, 659, 784, 1046, 1318, 1568];
  notes.forEach((f, i) => tone(sfxBus!, f, 0.16, "square", 0.045, now + i * 0.085));
  tone(sfxBus, 1046, 0.4, "triangle", 0.04, now + 0.52);
  noise(sfxBus, 0.4, 0.04, now + 0.45, 2600, "highpass", 0.4);
}

export function playPass() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  tone(sfxBus, 740, 0.05, "square", 0.03, ctx.currentTime, 180);
}

export function playSkid() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  noise(sfxBus, 0.3, 0.065, ctx.currentTime, 900, "bandpass", 2);
}

export function playTire() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  noise(sfxBus, 0.1, 0.04, ctx.currentTime, 1400, "bandpass", 1.6);
}

export function playGameOver() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  [523, 440, 349, 262].forEach((f, i) => tone(sfxBus!, f, 0.24, "triangle", 0.06, now + i * 0.16));
}

let musicHeat = 0;

export function setHeat(combo: number) {
  musicHeat = combo >= 5 ? 3 : combo >= 3 ? 2 : combo >= 2 ? 1 : 0;
}

export function setMusicTheme(theme: number) {
  musicTheme = ((theme % THEME_PITCH.length) + THEME_PITCH.length) % THEME_PITCH.length;
}

export function playCombo(level: number) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  const scales: Record<number, number[]> = {
    1: [659, 880],
    2: [587, 784, 988],
    3: [523, 659, 784, 1046],
    4: [523, 659, 784, 1046, 1318],
    5: [587, 740, 880, 1175, 1480],
    6: [659, 784, 988, 1318, 1568, 1976],
    7: [659, 831, 988, 1318, 1661, 1976, 2637],
  };
  const notes = scales[Math.min(7, Math.max(1, level))] ?? scales[1];
  notes.forEach((freq, i) => tone(sfxBus!, freq, 0.12, "triangle", 0.055, now + i * 0.055));
  notes.forEach((freq, i) => tone(sfxBus!, freq * 2, 0.08, "square", 0.018, now + i * 0.055));
  if (level >= 4) {
    noise(sfxBus, 0.28, 0.05, now, 2200, "highpass", 0.5);
    tone(sfxBus, 110, 0.28, "sawtooth", 0.045, now, 80);
  }
}

function stepDur() {
  return 0.168 - drive * 0.038 - musicHeat * 0.01 - (musicTheme === 2 ? 0.006 : 0);
}

function scheduleStep(when: number, index: number) {
  if (!ctx || !bgmBus || !getSettings().bgm) return;
  const i = index % 16;
  if (KICK[i]) kick(when);
  if (SNARE[i]) snare(when);
  hat(when, i % 4 === 2 || musicHeat > 0 || musicTheme === 2);
  const pitch = THEME_PITCH[musicTheme] ?? 1;
  const bass = BASS[i];
  if (bass) tone(bgmBus, bass * pitch, 0.12, "square", 0.07 + musicHeat * 0.012, when);
  if (musicHeat >= 2 && bass && i % 2 === 0) tone(bgmBus, bass * 2 * pitch, 0.08, "sawtooth", 0.03, when);
  const lead = LEAD[i];
  if (lead) tone(bgmBus, lead * pitch, 0.1, "square", 0.02 + drive * 0.012 + musicHeat * 0.008, when);
  if ((drive > 0.45 || musicHeat >= 1) && lead) {
    tone(bgmBus, lead * pitch * (musicHeat >= 3 ? 2 : 0.5), 0.1, "square", 0.014, when);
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
  void ensure();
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
  drive = Math.max(0, Math.min(1, speed / 60));
  hot = fired;
  if (!on || !getSettings().sfx || getSettings().muted) {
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
