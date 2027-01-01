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

/*
 * Cheer voice restraint (v3): the "박서준!" cheer is reserved for big beats
 * only and never plays more often than once every 9 seconds.
 */
export const VOICE_MIN_GAP_SEC = 9;

/* ------------------------------------------------------------------ */
/* v4 combo grade voices — 7 escalating shouts (차차차! → 하이퍼차!)      */
/* ------------------------------------------------------------------ */

export type ComboGradeSpec = {
  grade: number;
  file: string;
  text: string;
  /** Playback rate — rises with every grade so the shout sounds more excited. */
  rate: number;
  /** Presence EQ boost (dB) and stadium slapback level — both rise with grade. */
  presenceDb: number;
  echo: number;
  gain: number;
};

export const COMBO_GRADE_SPEC: ComboGradeSpec[] = [
  { grade: 1, file: "audio/combo-1-chachacha.mp3", text: "차차차!", rate: 1.0, presenceDb: 1.5, echo: 0.1, gain: 1.0 },
  { grade: 2, file: "audio/combo-2-giddong.mp3", text: "기똥차!", rate: 1.04, presenceDb: 2.6, echo: 0.14, gain: 1.04 },
  { grade: 3, file: "audio/combo-3-giga.mp3", text: "기가차!", rate: 1.08, presenceDb: 3.8, echo: 0.19, gain: 1.08 },
  { grade: 4, file: "audio/combo-4-super.mp3", text: "슈퍼차!", rate: 1.12, presenceDb: 5.0, echo: 0.24, gain: 1.12 },
  { grade: 5, file: "audio/combo-5-mega.mp3", text: "메가차!", rate: 1.16, presenceDb: 6.2, echo: 0.29, gain: 1.16 },
  { grade: 6, file: "audio/combo-6-ultra.mp3", text: "울트라차!", rate: 1.2, presenceDb: 7.4, echo: 0.34, gain: 1.2 },
  { grade: 7, file: "audio/combo-7-hyper.mp3", text: "하이퍼차!", rate: 1.25, presenceDb: 8.8, echo: 0.4, gain: 1.26 },
];

/** Grade voices never play faster than this (a new grade cuts the previous one). */
export const COMBO_VOICE_MIN_GAP_SEC = 0.9;

/**
 * v5 beyond-max grades (오메가차 / 인피니티차 / 갓차):
 * the same unhinged 하이퍼차 shout (combo-7-hyper.mp3) pushed from 1.25 → 1.35
 * with more presence and a longer stadium echo, capped at 1.35 so it stays intelligible.
 */
export type BeyondGradeSpec = { grade: number; text: string; rate: number; presenceDb: number; echo: number; gain: number };
export const BEYOND_GRADE_SPEC: Record<number, BeyondGradeSpec> = {
  8: { grade: 8, text: "오메가차!", rate: 1.28, presenceDb: 9.6, echo: 0.45, gain: 1.28 },
  10: { grade: 10, text: "인피니티차!", rate: 1.31, presenceDb: 10.4, echo: 0.5, gain: 1.3 },
  12: { grade: 12, text: "인피니티차!", rate: 1.32, presenceDb: 10.8, echo: 0.52, gain: 1.31 },
  15: { grade: 15, text: "갓차!", rate: 1.34, presenceDb: 11.4, echo: 0.56, gain: 1.32 },
};
export const BEYOND_VOICE_MAX_RATE = 1.35;

/** Resolve any grade ≥ 8 to its beyond-max voice spec (rate capped at 1.35). */
export function beyondGradeSpec(grade: number): BeyondGradeSpec {
  const g = Math.max(8, Math.floor(grade));
  if (BEYOND_GRADE_SPEC[g]) return BEYOND_GRADE_SPEC[g]!;
  if (g < 10) return BEYOND_GRADE_SPEC[8]!;
  if (g < 15) return { ...BEYOND_GRADE_SPEC[12]!, grade: g, rate: Math.min(BEYOND_VOICE_MAX_RATE, 1.25 + (g - 7) * 0.02) };
  return { ...BEYOND_GRADE_SPEC[15]!, grade: g, rate: BEYOND_VOICE_MAX_RATE };
}

const comboBuffers: (AudioBuffer | null)[] = [null, null, null, null, null, null, null];
const comboLoading = new Set<number>();
const comboMissing = new Set<number>();
let activeComboSource: AudioBufferSourceNode | null = null;
let activeComboUntil = 0;
let lastComboVoiceAt = -100;
let lastComboGradePlayed = 0;
let lastComboRatePlayed = 0;
let comboVoiceCuts = 0;
const comboVoiceLog: { grade: number; text: string; rate: number; at: number; combo: number; file: string }[] = [];

/** Recent combo-grade voice events (grade + playbackRate) — used by automated checks. */
export function getComboVoiceLog() {
  return comboVoiceLog.slice();
}

const voiceBuffers = new Map<VoiceKind, AudioBuffer>();
const voiceLoading = new Set<VoiceKind>();
const voiceMissing = new Set<VoiceKind>();
let voicesPreloaded = false;
let activeVoiceSource: AudioBufferSourceNode | null = null;
let activeVoicePriority = 0;
let activeVoiceUntil = 0;
let lastVoiceAt = -100;
const voiceHistory: string[] = [];
const voiceTimes: { kind: VoiceKind; text: string; at: number }[] = [];

/** Recent voice events (kind:text) — used by automated checks. */
export function getVoiceLog() {
  return voiceHistory.slice();
}

/** Recent voice events with performance.now() timestamps (ms) for cooldown checks. */
export function getVoiceLogDetailed() {
  return voiceTimes.slice();
}

function nowSec() {
  return (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
}

function voiceAllowed() {
  const settings = getSettings();
  return settings.voice && !settings.muted && !pageHidden;
}

function stopComboVoice() {
  if (activeComboSource) {
    try {
      activeComboSource.onended = null;
      activeComboSource.stop();
    } catch {
      /* already stopped */
    }
    activeComboSource = null;
    comboVoiceCuts += 1;
  }
  activeComboUntil = 0;
}

function stopActiveVoice() {
  stopComboVoice();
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
    /* v4 combo grade shout clips (7 mp3) */
    COMBO_GRADE_SPEC.forEach((spec, i) => {
      if (comboBuffers[i] || comboLoading.has(i) || comboMissing.has(i)) return;
      comboLoading.add(i);
      fetch(pub(`/${spec.file}`))
        .then((res) => {
          if (!res.ok) throw new Error(`combo voice ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => ctx!.decodeAudioData(data))
        .then((buffer) => {
          comboBuffers[i] = buffer;
        })
        .catch(() => {
          comboMissing.add(i);
        })
        .finally(() => {
          comboLoading.delete(i);
        });
    });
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
 * - hard global cooldown of 9 seconds (VOICE_MIN_GAP_SEC) regardless of priority
 * - callers only invoke this on big beats (combo ×5/×10/×15…, fever start,
 *   tank/sport transform, new best score, checkpoint)
 * - mp3 from public/audio when present, speechSynthesis ko-KR otherwise
 */
export function playVoice(kind: VoiceKind) {
  if (!voiceAllowed()) return;
  const spec = VOICE_SPEC[kind];
  const now = nowSec();
  if (now - lastVoiceAt < VOICE_MIN_GAP_SEC) return;
  if (now < activeVoiceUntil - 0.01) return;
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
  voiceTimes.push({ kind, text: spec.text, at: Math.round(now * 1000) });
  if (voiceTimes.length > 60) voiceTimes.shift();

  const buffer = voiceBuffers.get(kind);
  if (buffer && ctx && voiceBus) {
    if (ctx.state === "suspended" && !pageHidden) void ctx.resume();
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

/**
 * Play the combo grade shout for combo 1→7 (차차차! → 하이퍼차!).
 * - separate channel from the 9s-cooldown "박서준!" cheer: a new grade cuts the
 *   previous shout immediately (min 0.9s apart)
 * - every grade raises playbackRate (1.00 → 1.25), presence EQ, stadium slapback
 *   and gain, plus a synth hit/cheer layer whose brightness follows the grade so
 *   the voice audibly escalates from playful to unhinged
 */
export function playComboGrade(grade: number, combo = grade) {
  const rawGrade = Math.max(1, Math.floor(grade));
  const beyond = rawGrade > 7;
  const g = Math.min(7, rawGrade);
  const baseSpec = COMBO_GRADE_SPEC[g - 1]!;
  const bSpec = beyond ? beyondGradeSpec(rawGrade) : null;
  const spec = bSpec
    ? { rate: bSpec.rate, presenceDb: bSpec.presenceDb, echo: bSpec.echo, gain: bSpec.gain, text: bSpec.text }
    : { rate: baseSpec.rate, presenceDb: baseSpec.presenceDb, echo: baseSpec.echo, gain: baseSpec.gain, text: baseSpec.text };
  const bufferIndex = beyond ? 6 : g - 1;
  if (!voiceAllowed()) return;
  const now = nowSec();
  if (now - lastComboVoiceAt < COMBO_VOICE_MIN_GAP_SEC) return;
  stopComboVoice();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  lastComboVoiceAt = now;
  lastComboGradePlayed = rawGrade;
  lastComboRatePlayed = spec.rate;
  comboVoiceLog.push({ grade: rawGrade, text: spec.text, rate: spec.rate, at: Math.round(now * 1000), combo, file: baseSpec.file });
  if (comboVoiceLog.length > 60) comboVoiceLog.shift();

  /* escalating synth hit + crowd-air layer (lives on the SFX bus) */
  playGradeFanfare(beyond ? 8 : g);

  const buffer = comboBuffers[bufferIndex];
  if (buffer && ctx && voiceBus) {
    if (ctx.state === "suspended" && !pageHidden) void ctx.resume();
    const t0 = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = spec.rate;

    /* presence EQ: high-shelf + nasal mid peaking, both climb with the grade */
    const shelf = ctx.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 2600;
    shelf.gain.value = spec.presenceDb;
    const peak = ctx.createBiquadFilter();
    peak.type = "peaking";
    peak.frequency.value = 1250 + g * 110;
    peak.Q.value = 1.1;
    peak.gain.value = spec.presenceDb * 0.55;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 110;

    const dry = ctx.createGain();
    dry.gain.value = spec.gain;

    /* stadium slapback echo: short delay + feedback, wet level climbs with grade */
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.085 + g * 0.006;
    const fb = ctx.createGain();
    fb.gain.value = 0.16 + g * 0.028;
    const wet = ctx.createGain();
    wet.gain.value = spec.echo;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = "lowpass";
    echoLp.frequency.value = 3600;

    source.connect(hp);
    hp.connect(shelf);
    shelf.connect(peak);
    peak.connect(dry);
    dry.connect(voiceBus);
    peak.connect(delay);
    delay.connect(echoLp);
    echoLp.connect(fb);
    fb.connect(delay);
    echoLp.connect(wet);
    wet.connect(voiceBus);

    source.onended = () => {
      if (activeComboSource === source) {
        activeComboSource = null;
        activeComboUntil = 0;
      }
    };
    activeComboSource = source;
    const dur = buffer.duration / spec.rate;
    activeComboUntil = now + dur + 0.25;
    try {
      source.start(t0);
    } catch {
      activeComboSource = null;
      speechFallback(spec.text);
    }
    return;
  }

  if (!comboMissing.has(bufferIndex)) preloadVoices();
  /* speech fallback: pitch and rate climb with the grade too */
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      const synth = window.speechSynthesis;
      const utter = new SpeechSynthesisUtterance(spec.text);
      utter.lang = "ko-KR";
      utter.pitch = 1.0 + (g - 1) * 0.075;
      utter.rate = spec.rate;
      utter.volume = Math.max(0, Math.min(1, getSettings().voiceVol));
      synth.cancel();
      synth.speak(utter);
      activeComboUntil = now + 0.6 + spec.text.length * 0.12;
    } catch {
      /* ignore */
    }
  }
}

/** Last grade played + its rate (test hook). */
export function getComboVoiceState() {
  return {
    lastComboGradePlayed,
    lastComboRate: lastComboRatePlayed,
    cuts: comboVoiceCuts,
  };
}

/** Escalating synth hit that layers under the grade shout — brighter & louder with grade. */
function playGradeFanfare(g: number) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  const lift = 1 + (g - 1) * 0.09;
  /* deterministic pentatonic rise: every grade adds a note */
  const notes = [523, 659, 784, 1046, 1318, 1568, 1976];
  for (let i = 0; i < Math.min(notes.length, 2 + g); i++) {
    const f = (notes[i] ?? 523) * lift;
    tone(sfxBus, f, 0.11, "sawtooth", 0.025 + g * 0.004, now + i * 0.035);
    tone(sfxBus, f * 2, 0.08, "square", 0.012 + g * 0.002, now + i * 0.035);
  }
  /* crowd-air riser (noise sweep rises in pitch with the grade) */
  noiseSweep(sfxBus, now, 0.24 + g * 0.02, 500 + g * 140, 2600 + g * 520, 0.035 + g * 0.008, 1.3);
  if (g >= 4) {
    /* sub impact + crash shimmer once the shouts get frantic */
    tone(sfxBus, 96 - g * 4, 0.32, "sine", 0.06 + g * 0.012, now, -52);
    noise(sfxBus, 0.3, 0.03 + g * 0.006, now + 0.01, 4200 + g * 300, "highpass", 0.5);
  }
  if (g >= 6) {
    /* "치잉" sparkle stack at the top grades */
    for (let i = 0; i < 6; i++) tone(sfxBus, (1568 + i * 240) * lift, 0.08, "triangle", 0.02, now + 0.12 + i * 0.035);
  }
}

/* ------------------------------------------------------------------ */
/* Audio graph                                                         */
/* ------------------------------------------------------------------ */

let ctx: AudioContext | null = null;
let ctxPromise: Promise<void> | null = null;
let masterBus: GainNode | null = null;
let limiter: DynamicsCompressorNode | null = null;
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
let bgmDuck: GainNode | null = null;
let feverMode = false;

/* ------------------------------------------------------------------ */
/* Background / page-lifecycle gate                                    */
/* ------------------------------------------------------------------ */
/*
 * Every sound in the game (BGM mp3 buffers, procedural BGM, engine, SFX,
 * cheer voices) runs through one AudioContext. Mobile browsers (Android
 * Chrome / Naver Whale) keep that context audible when the browser is sent
 * to the background, so we suspend the whole graph the moment the page is
 * hidden, and resume it only when the page is visible again and the user
 * has not muted the game. There are no HTML <audio> elements in the game;
 * speechSynthesis (fire-and-forget fallback) is cancelled separately and
 * all active voice BufferSources are stopped so nothing carries over.
 *
 * window "blur" is deliberately NOT used: it fires for OS dialogs and
 * focus changes while the page is still on screen. Hidden / pagehide /
 * freeze cover minimize, tab switch, app switch and bfcache eviction.
 */

let pageHidden = false;
let suspendByHidden = false;
let lifecycleBound = false;
let lifecycleGain: GainNode | null = null;
let lifecycleEvents = 0;
let lifecycleLast = "";

function readableSettings() {
  const s = getSettings();
  return !s.muted && (s.bgm || s.sfx || s.voice);
}

/** Immediate gate between the limiter and the speakers (1 = open, 0 = silent). */
function setLifecycleGate(open: boolean) {
  if (!lifecycleGain || !ctx) return;
  try {
    lifecycleGain.gain.cancelScheduledValues(ctx.currentTime);
    lifecycleGain.gain.value = open ? 1 : 0;
  } catch {
    /* ignore */
  }
}

function hideAudio(reason: string) {
  pageHidden = true;
  lifecycleEvents += 1;
  lifecycleLast = `hide:${reason}`;
  if (!ctx) return;
  /* hard-gate the output immediately (covers browsers that delay suspend()) */
  setLifecycleGate(false);
  /* voices & speechSynthesis are not part of the AudioContext graph */
  stopActiveVoice();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  /* freeze the whole Web Audio graph: BGM buffers, engine, scheduled SFX */
  if (ctx.state === "running") {
    suspendByHidden = true;
    void ctx.suspend().catch(() => {
      suspendByHidden = false;
    });
  }
}

function showAudio(reason: string) {
  pageHidden = false;
  lifecycleEvents += 1;
  lifecycleLast = `show:${reason}`;
  if (!ctx) return;
  /* stay silent if the user muted the game (or switched every channel off) */
  if (!readableSettings()) {
    suspendByHidden = false;
    setLifecycleGate(false);
    return;
  }
  setLifecycleGate(true);
  /* resume only if WE paused it for backgrounding (never un-mute or force-start) */
  if (suspendByHidden) {
    suspendByHidden = false;
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  }
}

function bindLifecycle() {
  if (lifecycleBound || typeof window === "undefined" || typeof document === "undefined") return;
  lifecycleBound = true;
  pageHidden = document.visibilityState === "hidden" || document.hidden === true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" || document.hidden === true) hideAudio("visibilitychange");
    else showAudio("visibilitychange");
  });
  window.addEventListener("pagehide", () => hideAudio("pagehide"));
  window.addEventListener("pageshow", () => {
    if (!(document.visibilityState === "hidden" || document.hidden === true)) showAudio("pageshow");
  });
  /* Page Lifecycle API: Chrome/Android fires freeze right before the page is frozen */
  window.addEventListener("freeze", () => hideAudio("freeze"));
}

/* ------------------------------------------------------------------ */
/* v5 BGM: 100% original arcade racing MP3s (race 140 BPM / fever 165) */
/* ------------------------------------------------------------------ */

export const BGM_TRACKS = {
  race: "audio/bgm-race.mp3",
  fever: "audio/bgm-fever.mp3",
} as const;

export type BgmTrackId = keyof typeof BGM_TRACKS;

const bgmFile = {
  loading: false,
  loaded: false,
  failed: false,
  buffers: { race: null as AudioBuffer | null, fever: null as AudioBuffer | null },
  sources: { race: null as AudioBufferSourceNode | null, fever: null as AudioBufferSourceNode | null },
  gains: { race: null as GainNode | null, fever: null as GainNode | null },
  rates: { race: 1, fever: 1 },
  started: false,
  crossfades: 0,
  active: "race" as BgmTrackId,
  combo: 0,
};

function bgmFileReady() {
  return bgmFile.loaded && bgmFile.started;
}

/** Fetch + decode the two original MP3 tracks. Any failure falls back to the procedural synth. */
function preloadBgmFiles() {
  if (typeof window === "undefined" || bgmFile.loading || bgmFile.loaded || bgmFile.failed) return;
  bgmFile.loading = true;
  void ensure().then(() => {
    if (!ctx) {
      bgmFile.loading = false;
      bgmFile.failed = true;
      return;
    }
    const load = (id: BgmTrackId) =>
      fetch(pub(`/${BGM_TRACKS[id]}`))
        .then((res) => {
          if (!res.ok) throw new Error(`bgm ${id} ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => ctx!.decodeAudioData(data));
    load("race")
      .then((raceBuf) => {
        bgmFile.buffers.race = raceBuf;
        return load("fever")
          .then((feverBuf) => {
            bgmFile.buffers.fever = feverBuf;
          })
          .catch(() => {
            bgmFile.buffers.fever = null;
          });
      })
      .then(() => {
        bgmFile.loaded = true;
        bgmFile.loading = false;
        startBgmSources();
      })
      .catch(() => {
        bgmFile.failed = true;
        bgmFile.loading = false;
      });
  });
}

function applyBgmFileMix(now: number, fade: number) {
  if (!ctx) return;
  const active: BgmTrackId = feverMode && bgmFile.sources.fever ? "fever" : "race";
  bgmFile.active = active;
  const targets: Record<BgmTrackId, number> = { race: active === "race" ? 1 : 0, fever: active === "fever" ? 1 : 0 };
  (Object.keys(targets) as BgmTrackId[]).forEach((id) => {
    const g = bgmFile.gains[id];
    if (!g) return;
    g.gain.cancelScheduledValues(now);
    if (fade <= 0.001) {
      g.gain.setValueAtTime(targets[id], now);
    } else {
      const cur = g.gain.value;
      g.gain.setValueAtTime(cur, now);
      g.gain.linearRampToValueAtTime(targets[id], now + fade);
    }
  });
}

function startBgmSources() {
  if (!ctx || !bgmBus || bgmFile.started) return;
  const t = ctx.currentTime;
  (["race", "fever"] as BgmTrackId[]).forEach((id) => {
    const buf = bgmFile.buffers[id];
    if (!buf) return;
    const gain = ctx!.createGain();
    gain.gain.value = id === "race" ? 1 : 0;
    gain.connect(bgmBus!);
    const src = ctx!.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = bgmFile.rates[id];
    src.connect(gain);
    try {
      src.start(t);
    } catch {
      return;
    }
    bgmFile.sources[id] = src;
    bgmFile.gains[id] = gain;
  });
  bgmFile.started = true;
  applyBgmFileMix(t, 0);
  if (ctx.state === "suspended" && !pageHidden) void ctx.resume();
}

/** Combo intensity nudges the BGM playbackRate slightly (1.00 → 1.08 max). */
export function setBgmIntensity(combo: number) {
  const c = Math.max(0, combo);
  bgmFile.combo = c;
  const rate = 1 + Math.min(0.08, c * 0.004);
  bgmFile.rates.race = rate;
  bgmFile.rates.fever = rate;
  if (!ctx) return;
  (["race", "fever"] as BgmTrackId[]).forEach((id) => {
    const s = bgmFile.sources[id];
    if (!s) return;
    try {
      s.playbackRate.setTargetAtTime(rate, ctx!.currentTime, 0.15);
    } catch {
      s.playbackRate.value = rate;
    }
  });
}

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

/* Eurobeat / synth-rock 32-step arrangement (A minor progression: Am - F - C - G). */
const PROG = [
  { root: 55.0, chord: [0, 3, 7, 12] },
  { root: 43.65, chord: [0, 4, 7, 12] },
  { root: 65.41, chord: [0, 4, 7, 12] },
  { root: 49.0, chord: [0, 4, 7, 12] },
];
const LEAD_SEQ = [
  2, -1, 3, 2, 1, -1, 2, 3, 2, -1, 3, 2, 1, -1, 0, 1, 2, 3, 3, -1, 2, 1, -1, 2, 3, -1, 2, 1, 0, 1, 2, -1,
];
const KICK_PATTERN = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0];
const SNARE_PATTERN = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
const BASS_PATTERN = [1, 0, 1, 1, 0, 1, 1, 1];
const THEME_PITCH = [1, 0.944, 1.122];

function ensure(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  bindLifecycle();
  if (!ctx) {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return Promise.resolve();
    ctx = new AudioCtor();
    masterBus = ctx.createGain();
    masterBus.gain.value = 0.86;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;
    /* brick-wall style safety limiter so layered SFX never clip */
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    masterBus.connect(comp);
    comp.connect(limiter);
    /* lifecycle gate sits between the limiter and the speakers so the page can
       silence everything instantly on hide without touching the user's mix */
    lifecycleGain = ctx.createGain();
    lifecycleGain.gain.value = pageHidden ? 0 : 1;
    limiter.connect(lifecycleGain);
    lifecycleGain.connect(ctx.destination);
    sfxBus = ctx.createGain();
    bgmBus = ctx.createGain();
    bgmDuck = ctx.createGain();
    voiceBus = ctx.createGain();
    sfxBus.connect(masterBus);
    bgmBus.connect(bgmDuck);
    bgmDuck.connect(masterBus);
    voiceBus.connect(masterBus);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    applyMix(getSettings());
    subscribeSettings(applyMix);
  }
  /* hidden page: never (re)start audio — suspend() is already in effect */
  if (pageHidden) {
    setLifecycleGate(false);
    ctxPromise = null;
    return Promise.resolve();
  }
  if (lifecycleGain && lifecycleGain.gain.value === 0) setLifecycleGate(true);
  if (ctx.state === "suspended") {
    ctxPromise = ctx.resume().catch(() => undefined);
  } else {
    ctxPromise = null;
  }
  return ctxPromise ?? Promise.resolve();
}

function applyMix(settings: Settings) {
  /* mix balance: SFX sits on top (1.0x), BGM scaled to 0.5x so effects are never buried */
  if (masterBus) masterBus.gain.value = settings.muted ? 0 : 0.86;
  if (sfxBus) sfxBus.gain.value = settings.sfx ? settings.sfxVol * 1.0 : 0;
  if (bgmBus) bgmBus.gain.value = settings.bgm ? settings.bgmVol * 0.5 : 0;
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
  /* unmuting while the page is visible wakes a context we parked on hide */
  if (!pageHidden && ctx && ctx.state === "suspended" && settings.muted === false) {
    if (lifecycleGain && lifecycleGain.gain.value === 0) setLifecycleGate(true);
    suspendByHidden = false;
    void ctx.resume().catch(() => undefined);
  }
}

function sfxOn() {
  return Boolean(ctx && sfxBus && getSettings().sfx && !getSettings().muted && !pageHidden);
}

/* ------------------------------------------------------------------ */
/* v8 (2027-01-01): 터보 발사음 + 차량 충돌 "쿵!" 전용 SFX                 */
/* ------------------------------------------------------------------ */

export const TURBO_SFX_COOLDOWN = 0.12;
export const CRASH_SFX_COOLDOWN = 0.16;

const sfxLog = {
  turboLaunch: 0,
  turboRequests: 0,
  turboThrottled: 0,
  turboBlocked: 0,
  turboLastAt: -10,
  crashKung: 0,
  crashRequests: 0,
  crashThrottled: 0,
  crashBlocked: 0,
  crashLastAt: -10,
  crashChain: 0,
};

/** 검증용 SFX 호출 로그(재생 횟수·쿨다운으로 막힌 횟수·음소거로 막힌 횟수). */
export function getSfxLog() {
  return {
    ...sfxLog,
    turboCooldown: TURBO_SFX_COOLDOWN,
    crashCooldown: CRASH_SFX_COOLDOWN,
    sfxEnabled: Boolean(ctx && sfxBus && getSettings().sfx && !getSettings().muted && !pageHidden),
    ctxState: ctx?.state ?? "none",
  };
}

/** 터보(부스터) 발사음 — 저음 펀치 + 상승 밴드패스 스윕(우쉬) + 제트 휘파람 + 짜릿한 스파클. */
export function playTurboLaunch() {
  sfxLog.turboRequests += 1;
  if (!sfxOn() || !ctx || !sfxBus) {
    sfxLog.turboBlocked += 1;
    return;
  }
  const now = ctx.currentTime;
  if (now - sfxLog.turboLastAt < TURBO_SFX_COOLDOWN) {
    sfxLog.turboThrottled += 1;
    return;
  }
  sfxLog.turboLastAt = now;
  sfxLog.turboLaunch += 1;
  const bus = sfxBus;

  /* 저음 펀치: 서브 드롭 150→42Hz + 사각파 바디 */
  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(150, now);
  sub.frequency.exponentialRampToValueAtTime(42, now + 0.3);
  const subAmp = ctx.createGain();
  subAmp.gain.setValueAtTime(0.34, now);
  subAmp.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
  sub.connect(subAmp);
  subAmp.connect(bus);
  sub.start(now);
  sub.stop(now + 0.4);
  tone(bus, 78, 0.24, "square", 0.12, now, -36);

  /* 엔진 회전: 톱니파 90→330Hz + 로우패스로 열리는 배기음 */
  const rev = ctx.createOscillator();
  rev.type = "sawtooth";
  rev.frequency.setValueAtTime(90, now);
  rev.frequency.exponentialRampToValueAtTime(330, now + 0.42);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 1.4;
  lp.frequency.setValueAtTime(420, now);
  lp.frequency.exponentialRampToValueAtTime(3600, now + 0.34);
  const revAmp = ctx.createGain();
  revAmp.gain.setValueAtTime(0.0001, now);
  revAmp.gain.exponentialRampToValueAtTime(0.12, now + 0.04);
  revAmp.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
  rev.connect(lp);
  lp.connect(revAmp);
  revAmp.connect(bus);
  rev.start(now);
  rev.stop(now + 0.54);

  /* 우쉬: 500→7800Hz 밴드패스 스윕 + 뒤따르는 제트 휘파람(2600→700Hz) */
  noiseSweep(bus, now, 0.44, 500, 7800, 0.17, 1.5);
  noiseSweep(bus, now + 0.05, 0.36, 2900, 780, 0.075, 4.2);
  noise(bus, 0.1, 0.09, now + 0.015, 3200, "highpass", 0.6);

  /* 짜릿한 스파클: 짧게 치고 올라가는 트라이앵글 아르페지오 */
  [1175, 1568, 2093, 2637].forEach((f, i) => tone(bus, f, 0.1, "triangle", 0.034 - i * 0.004, now + 0.06 + i * 0.045));
  tone(bus, 3136, 0.14, "square", 0.016, now + 0.24);
}

/** 차량 충돌 "쿵!" — 서브베이스 임팩트 + 짧은 노이즈 버스트 + 금속 울림. 연속 충돌은 쿨다운으로 묶는다. */
export function playCrashKung(weight = 1) {
  sfxLog.crashRequests += 1;
  if (!sfxOn() || !ctx || !sfxBus) {
    sfxLog.crashBlocked += 1;
    return;
  }
  const now = ctx.currentTime;
  if (now - sfxLog.crashLastAt < CRASH_SFX_COOLDOWN) {
    sfxLog.crashThrottled += 1;
    sfxLog.crashChain += 1;
    return;
  }
  sfxLog.crashLastAt = now;
  sfxLog.crashKung += 1;
  const bus = sfxBus;
  const w = Math.max(0.6, Math.min(1.4, weight));

  /* 서브베이스 임팩트: 128→30Hz 드롭 */
  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(128, now);
  sub.frequency.exponentialRampToValueAtTime(30, now + 0.42);
  const subAmp = ctx.createGain();
  subAmp.gain.setValueAtTime(0.52 * w, now);
  subAmp.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
  sub.connect(subAmp);
  subAmp.connect(bus);
  sub.start(now);
  sub.stop(now + 0.62);

  /* 묵직한 바디: 사각파 84→34Hz + 트라이앵글 */
  tone(bus, 84, 0.34, "square", 0.17 * w, now, -48);
  tone(bus, 54, 0.46, "triangle", 0.14 * w, now, -20);

  /* 짧은 노이즈 버스트: 로우패스 몸통 + 중역 크런치 */
  noise(bus, 0.32, 0.27 * w, now, 190, "lowpass", 0.7);
  noise(bus, 0.15, 0.13 * w, now + 0.008, 950, "bandpass", 0.9);
  noise(bus, 0.2, 0.07 * w, now + 0.03, 2600, "highpass", 0.6);

  /* 금속 울림(쇠 부딪힘): 짧게 감쇠하는 불협화음 톤 */
  tone(bus, 392, 0.14, "triangle", 0.055 * w, now + 0.012, -120);
  tone(bus, 611, 0.12, "triangle", 0.04 * w, now + 0.02, -190);
  tone(bus, 1049, 0.16, "triangle", 0.026 * w, now + 0.026, -260);

  /* 잔해 파편이 흩어지는 짧은 꼬리 */
  noise(bus, 0.5, 0.055 * w, now + 0.06, 2100, "bandpass", 1.3);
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

function kick(when: number, weight = 1) {
  if (!ctx || !bgmBus) return;
  tone(bgmBus, 165, 0.13, "sine", 0.24 * weight, when, -118);
  noise(bgmBus, 0.04, 0.055 * weight, when, 180, "lowpass", 1);
}

function snare(when: number) {
  if (!bgmBus) return;
  noise(bgmBus, 0.13, 0.075, when, 1900, "highpass", 0.7);
  tone(bgmBus, 196, 0.08, "triangle", 0.045, when, -40);
}

function clap(when: number) {
  if (!bgmBus) return;
  noise(bgmBus, 0.05, 0.04, when, 1400, "bandpass", 1.1);
  noise(bgmBus, 0.05, 0.035, when + 0.012, 1600, "bandpass", 1.1);
}

function hat(when: number, open: boolean) {
  if (!bgmBus) return;
  noise(bgmBus, open ? 0.09 : 0.035, open ? 0.04 : 0.024, when, 8200, "highpass", 0.6);
}

function crash(when: number) {
  if (!bgmBus) return;
  noise(bgmBus, 0.6, 0.06, when, 5200, "highpass", 0.5);
  noise(bgmBus, 0.24, 0.04, when, 3200, "bandpass", 0.9);
}

function noiseSweep(bus: GainNode, when: number, dur: number, f0: number, f1: number, gain: number, q = 1.2) {
  if (!ctx || !noiseBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = q;
  filter.frequency.setValueAtTime(Math.max(40, f0), when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, f1), when + dur);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + dur * 0.35);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  src.connect(filter);
  filter.connect(amp);
  amp.connect(bus);
  src.start(when);
  src.stop(when + dur + 0.03);
}

/** Bandpass sweep with stereo panning (doppler fly-by for near misses). */
function panSweep(
  bus: GainNode,
  when: number,
  dur: number,
  f0: number,
  f1: number,
  gain: number,
  panFrom: number,
  panTo: number,
  type: BiquadFilterType = "bandpass",
  q = 1.3,
) {
  if (!ctx || !noiseBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(Math.max(40, f0), when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, f1), when + dur);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + dur * 0.2);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  let tail: AudioNode = bus;
  const anyCtx = ctx as AudioContext & { createStereoPanner?: () => StereoPannerNode };
  if (typeof anyCtx.createStereoPanner === "function") {
    const p = anyCtx.createStereoPanner();
    p.pan.setValueAtTime(Math.max(-1, Math.min(1, panFrom)), when);
    p.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, panTo)), when + dur);
    p.connect(bus);
    tail = p;
  }
  src.connect(filter);
  filter.connect(amp);
  amp.connect(tail);
  src.start(when);
  src.stop(when + dur + 0.03);
}

/** Modulated high-bandpass tire friction squeal ("끼이-익!") around 1.6~2.6 kHz. */
function skidNoise(bus: GainNode, when: number, dur: number, gain: number, center = 2050, q = 5.5) {
  if (!ctx || !noiseBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(center, when);
  bp.frequency.linearRampToValueAtTime(center * 1.18, when + dur * 0.45);
  bp.frequency.linearRampToValueAtTime(center * 0.86, when + dur);
  bp.Q.value = q;
  /* wobble the friction filter (stick-slip) */
  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.setValueAtTime(14, when);
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 380;
  lfo.connect(lfoGain);
  lfoGain.connect(bp.frequency);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 1100;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + 0.025);
  amp.gain.setValueAtTime(gain, when + dur * 0.55);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  /* shimmer flutter */
  const flutter = ctx.createGain();
  flutter.gain.value = 0.8;
  const trem = ctx.createOscillator();
  trem.type = "sine";
  trem.frequency.setValueAtTime(11, when);
  const tremGain = ctx.createGain();
  tremGain.gain.value = 0.2;
  trem.connect(tremGain);
  tremGain.connect(flutter.gain);
  src.connect(bp);
  bp.connect(hp);
  hp.connect(amp);
  amp.connect(flutter);
  flutter.connect(bus);
  src.start(when);
  src.stop(when + dur + 0.03);
  lfo.start(when);
  lfo.stop(when + dur + 0.03);
  trem.start(when);
  trem.stop(when + dur + 0.03);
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
  /* heavy suspension landing: body thud + rebound rattle */
  tone(sfxBus, 98, 0.24, "sine", 0.22, now, -54);
  tone(sfxBus, 58, 0.36, "triangle", 0.14, now, -16);
  noise(sfxBus, 0.28, 0.13, now, 220, "lowpass", 0.7);
  noise(sfxBus, 0.1, 0.055, now + 0.005, 1700, "bandpass", 1.1);
  tone(sfxBus, 150, 0.07, "triangle", 0.055, now + 0.09, -40);
  noise(sfxBus, 0.09, 0.045, now + 0.11, 900, "bandpass", 1.4);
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
  /* launch acceleration: exhaust saw + lowpass sweep + turbo jet whistle */
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(62, now);
  osc.frequency.exponentialRampToValueAtTime(215, now + 0.55);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 1.2;
  lp.frequency.setValueAtTime(220, now);
  lp.frequency.exponentialRampToValueAtTime(2400, now + 0.5);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.exponentialRampToValueAtTime(0.19, now + 0.05);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + 0.64);
  osc.connect(lp);
  lp.connect(amp);
  amp.connect(sfxBus);
  osc.start(now);
  osc.stop(now + 0.68);
  tone(sfxBus, 56, 0.5, "sine", 0.18, now, 30);
  /* jet turbine whistle rising */
  noiseSweep(sfxBus, now, 0.5, 2400, 6400, 0.08, 4.5);
  /* air whoosh + ignition pop */
  noiseSweep(sfxBus, now, 0.42, 420, 3600, 0.09, 1.1);
  noise(sfxBus, 0.12, 0.07, now + 0.02, 1200, "highpass", 0.6);
  tone(sfxBus, 780, 0.1, "square", 0.03, now + 0.04, 380);
}

export function playCrash() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  /* short metallic crunch + crumple debris + glancing tire chirp */
  noise(sfxBus, 0.16, 0.2, now, 2400, "bandpass", 1.6);
  noise(sfxBus, 0.12, 0.14, now + 0.02, 3800, "highpass", 0.8);
  tone(sfxBus, 320, 0.1, "square", 0.07, now, -180);
  tone(sfxBus, 510, 0.08, "square", 0.05, now + 0.02, -230);
  noise(sfxBus, 0.34, 0.1, now + 0.04, 900, "bandpass", 0.8);
  skidNoise(sfxBus, now + 0.02, 0.24, 0.075, 2100, 5);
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
  /* turbo pickup: quick engine swell + jet hiss + bright chime */
  tone(sfxBus, 140, 0.24, "sawtooth", 0.08, now, 320);
  noiseSweep(sfxBus, now, 0.24, 900, 4400, 0.07, 2.2);
  noise(sfxBus, 0.12, 0.05, now, 1400, "highpass", 0.6);
  tone(sfxBus, 880, 0.09, "square", 0.035, now + 0.05, 660);
  tone(sfxBus, 1320, 0.12, "triangle", 0.04, now + 0.11);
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
  const now = ctx.currentTime;
  skidNoise(sfxBus, now, 0.5, 0.14, 2050, 5.5);
  noise(sfxBus, 0.6, 0.06, now + 0.05, 300, "lowpass", 0.6);
  tone(sfxBus, 210, 0.32, "triangle", 0.05, now, 90);
}

/** Side-swipe: brief high squeal + light metal scrape (glancing contact, no crash). */
export function playScrape() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  skidNoise(sfxBus, now, 0.34, 0.15, 2350, 6);
  noise(sfxBus, 0.14, 0.1, now, 3600, "bandpass", 2.4);
  tone(sfxBus, 1320, 0.09, "triangle", 0.04, now, -520);
  tone(sfxBus, 90, 0.16, "sine", 0.1, now, -30);
}

/** v6 칼추월 (lane-change slice): quick rising "슝!" whoosh + bright ping. */
export function playSlice() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  panSweep(sfxBus, now, 0.2, 900, 2600, 0.09, 0.5, -0.45, "bandpass", 1.6);
  tone(sfxBus, 1320, 0.1, "triangle", 0.05, now + 0.03);
  tone(sfxBus, 1980, 0.12, "triangle", 0.035, now + 0.08);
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
  const lv = Math.min(7, Math.max(1, level));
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
  const notes = scales[lv] ?? scales[1]!;
  const lift = 1 + (lv - 1) * 0.03;
  notes.forEach((freq, i) => tone(sfxBus!, freq * lift, 0.13, "triangle", 0.058, now + i * 0.05));
  notes.forEach((freq, i) => tone(sfxBus!, freq * 2 * lift, 0.085, "square", 0.02, now + i * 0.05));
  // harmony layer from combo 3
  if (lv >= 3) {
    notes.forEach((freq, i) => tone(sfxBus!, freq * 0.75 * lift, 0.12, "sawtooth", 0.016, now + i * 0.05 + 0.012));
    // percussion impact: "팡!"
    noise(sfxBus, 0.3, 0.06 + lv * 0.008, now, 2400, "highpass", 0.5);
    tone(sfxBus, 110, 0.3, "sawtooth", 0.05, now, 90);
  }
  if (lv >= 4) {
    noise(sfxBus, 0.22, 0.05, now + 0.04, 900, "bandpass", 0.7);
    tone(sfxBus, 196, 0.16, "triangle", 0.04, now, 60);
  }
  if (lv >= 5) {
    // sub boom + sparkling high arpeggio -> "두둥! 치잉!"
    tone(sfxBus, 98, 0.42, "sine", 0.11, now, -58);
    noise(sfxBus, 0.4, 0.07, now + 0.02, 3200, "highpass", 0.6);
    for (let i = 0; i < 5; i++) tone(sfxBus!, 1568 + i * 220, 0.09, "square", 0.022, now + 0.18 + i * 0.045);
  }
  if (lv >= 7) {
    noise(sfxBus, 0.55, 0.075, now + 0.1, 5600, "highpass", 0.5);
    tone(sfxBus, 1308, 0.5, "triangle", 0.04, now + 0.3);
    tone(sfxBus, 1962, 0.5, "triangle", 0.035, now + 0.34);
  }
}

/* New combo / fever / tank / impact SFX */

export function playNearMiss(level: number, pan = 0) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const lv = Math.max(1, Math.min(7, level));
  const now = ctx.currentTime;
  const dir = pan === 0 ? (lv % 2 === 0 ? 1 : -1) : Math.sign(pan);
  /* stereo doppler fly-by "휙!" (whooshes across the stereo field) */
  panSweep(sfxBus, now, 0.3, 1900 + lv * 160, 720 + lv * 40, 0.1, dir * 0.75, -dir * 0.55, "bandpass", 1.5);
  noiseSweep(sfxBus, now, 0.22, 380 + lv * 60, 2600 + lv * 260, 0.05, 1.2);
  /* clear chime — risk/reward confirmation */
  const base = 1046 + lv * 60;
  tone(sfxBus, base, 0.14, "triangle", 0.055, now + 0.05);
  tone(sfxBus, base * 1.5, 0.18, "triangle", 0.045, now + 0.1);
  tone(sfxBus, base * 2, 0.12, "square", 0.018, now + 0.13);
}

export function playFeverStart() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // BGM riser + crash + chord stab (only when music is audible)
  if (bgmBus && getSettings().bgm) {
    noiseSweep(bgmBus, now, 0.48, 380, 5600, 0.09, 1.2);
    tone(bgmBus, 170, 0.45, "sawtooth", 0.075, now, 900);
    crash(now + 0.46);
    [523, 659, 784, 1046].forEach((f) => tone(bgmBus!, f, 0.5, "square", 0.032, now + 0.46));
    tone(bgmBus, 55, 0.75, "sawtooth", 0.12, now + 0.46, -28);
  }
  if (!sfxOn() || !sfxBus) return;
  noiseSweep(sfxBus, now, 0.46, 300, 5200, 0.1, 1.3);
  tone(sfxBus, 180, 0.42, "sawtooth", 0.07, now, 900);
  tone(sfxBus, 360, 0.42, "square", 0.04, now, 1800);
  const notes = [523, 659, 784, 1046, 1318];
  notes.forEach((f, i) => tone(sfxBus!, f, 0.3, "square", 0.05, now + 0.42 + i * 0.04));
  noise(sfxBus, 0.45, 0.1, now + 0.42, 4800, "highpass", 0.6);
  tone(sfxBus, 70, 0.55, "sawtooth", 0.12, now + 0.42, -20);
}

export function playFeverEnd() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  [1046, 880, 740, 587].forEach((f, i) => tone(sfxBus!, f, 0.16, "triangle", 0.05, now + i * 0.07));
  noise(sfxBus, 0.25, 0.04, now, 1800, "bandpass", 0.8);
}

export function playThud() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  /* frontal crash body thud: deep 110Hz->28Hz sub drop + lowpass body slam */
  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(110, now);
  sub.frequency.exponentialRampToValueAtTime(28, now + 0.38);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.38, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
  sub.connect(g);
  g.connect(sfxBus);
  sub.start(now);
  sub.stop(now + 0.6);
  tone(sfxBus, 64, 0.46, "square", 0.13, now, -22);
  noise(sfxBus, 0.42, 0.24, now, 170, "lowpass", 0.7);
  noise(sfxBus, 0.2, 0.08, now + 0.01, 800, "bandpass", 1.0);
  tone(sfxBus, 150, 0.2, "triangle", 0.1, now, -90);
}

export function playCannon() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  /* tank cannon: sub drop 140->32Hz + noise burst + metallic clank / recoil ring */
  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(140, now);
  sub.frequency.exponentialRampToValueAtTime(32, now + 0.55);
  const subAmp = ctx.createGain();
  subAmp.gain.setValueAtTime(0.42, now);
  subAmp.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
  sub.connect(subAmp);
  subAmp.connect(sfxBus);
  sub.start(now);
  sub.stop(now + 0.74);
  tone(sfxBus, 190, 0.3, "sawtooth", 0.19, now, -140);
  noise(sfxBus, 0.5, 0.26, now, 520, "lowpass", 0.6);
  noise(sfxBus, 0.34, 0.16, now + 0.02, 1400, "bandpass", 0.7);
  noise(sfxBus, 0.28, 0.1, now + 0.05, 4200, "highpass", 0.5);
  /* metallic clank + ring-out */
  tone(sfxBus, 1860, 0.16, "triangle", 0.05, now + 0.015, -460);
  tone(sfxBus, 2740, 0.12, "triangle", 0.035, now + 0.02, -680);
  tone(sfxBus, 3320, 0.22, "triangle", 0.025, now + 0.025, -800);
  noise(sfxBus, 0.22, 0.05, now + 0.03, 3400, "bandpass", 6);
  /* recoil thump tail */
  tone(sfxBus, 68, 0.5, "sine", 0.12, now + 0.12, -22);
}

export function playExplosion() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 70, 0.6, "sawtooth", 0.16, now, -30);
  noise(sfxBus, 0.7, 0.22, now, 420, "lowpass", 0.6);
  noise(sfxBus, 0.4, 0.12, now + 0.03, 2200, "bandpass", 0.8);
  noise(sfxBus, 0.3, 0.08, now + 0.08, 5200, "highpass", 0.5);
  tone(sfxBus, 220, 0.2, "square", 0.06, now + 0.02, -160);
}

export function playTankTransform() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  [220, 330, 440, 660, 880].forEach((f, i) => tone(sfxBus!, f, 0.14, "sawtooth", 0.05, now + i * 0.06));
  noise(sfxBus, 0.5, 0.08, now, 2600, "bandpass", 0.9);
  tone(sfxBus, 80, 0.5, "sine", 0.14, now, 40);
}

export function playSportTransform() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  // engine rev-up + neon shimmer
  tone(sfxBus, 120, 0.45, "sawtooth", 0.09, now, 780);
  tone(sfxBus, 240, 0.45, "square", 0.04, now + 0.03, 1500);
  noiseSweep(sfxBus, now, 0.5, 400, 6200, 0.08, 1.4);
  [880, 1108, 1318, 1760].forEach((f, i) => tone(sfxBus!, f, 0.16, "triangle", 0.05, now + 0.26 + i * 0.05));
  tone(sfxBus, 65, 0.5, "sine", 0.14, now, -20);
}

export function playRamp() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  /* springboard launch: thwack + rising air tone + wind whoosh */
  tone(sfxBus, 130, 0.16, "square", 0.09, now, -50);
  noise(sfxBus, 0.14, 0.09, now, 700, "lowpass", 0.7);
  noiseSweep(sfxBus, now, 0.42, 360, 3200, 0.1, 1.2);
  tone(sfxBus, 220, 0.36, "triangle", 0.07, now + 0.02, 640);
  tone(sfxBus, 440, 0.3, "sine", 0.04, now + 0.06, 880);
}

export function playStunt() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  // landing shockwave + victory chime
  tone(sfxBus, 90, 0.4, "sine", 0.16, now, -60);
  noise(sfxBus, 0.5, 0.12, now, 380, "lowpass", 0.7);
  noise(sfxBus, 0.35, 0.07, now + 0.02, 3600, "highpass", 0.5);
  [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(sfxBus!, f, 0.16, "square", 0.045, now + 0.06 + i * 0.05));
  tone(sfxBus, 1568, 0.4, "triangle", 0.04, now + 0.34);
}

/**
 * v5 beyond-max milestone hit (×8 오메가차 / ×10 인피니티차 / ×12 / ×15 갓차 / ×20, ×25, ×30…):
 * rising synth break → two-tone siren → sub impact → bright ascending arpeggio.
 * Intensity climbs with the combo count.
 */
export function playMilestone(combo: number) {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  const k = Math.min(1, Math.max(0, (combo - 8) / 24));
  const lift = 0.5 + k * 0.5;
  /* riser */
  noiseSweep(sfxBus, now, 0.42, 420 + combo * 12, 5200 + combo * 80, 0.095, 1.3);
  /* sirens */
  const siren = 620 + k * 420;
  tone(sfxBus, siren, 0.2, "sawtooth", 0.08, now, 460);
  tone(sfxBus, siren * 1.5, 0.2, "square", 0.045, now + 0.16, 520);
  tone(sfxBus, siren * 2, 0.22, "sawtooth", 0.04, now + 0.32, 620);
  /* impact */
  tone(sfxBus, 130, 0.5, "sine", 0.2, now + 0.36, -92);
  tone(sfxBus, 60, 0.55, "triangle", 0.12, now + 0.36, -26);
  noise(sfxBus, 0.36, 0.12, now + 0.34, 1400 + k * 1600, "bandpass", 0.7);
  noise(sfxBus, 0.4, 0.03 + k * 0.02, now + 0.36, 5200 + k * 1600, "highpass", 0.5);
  /* ascending arpeggio */
  const notes = [523, 659, 784, 1046, 1318, 1568, 2093, 2637];
  notes.forEach((f, i) => {
    tone(sfxBus!, f * lift, 0.14, "square", 0.045, now + 0.4 + i * 0.042);
    tone(sfxBus!, f * 2 * lift, 0.09, "sawtooth", 0.02, now + 0.4 + i * 0.042);
  });
  tone(sfxBus, 1046 * lift * 2, 0.5, "triangle", 0.05, now + 0.78);
}

/** v5 COMBO BREAK! — descending glitch zap + glass shatter + low thud. */
export function playComboBreak() {
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  tone(sfxBus, 520, 0.22, "sawtooth", 0.09, now, -410);
  tone(sfxBus, 300, 0.26, "square", 0.07, now + 0.04, -250);
  tone(sfxBus, 70, 0.3, "sine", 0.14, now, -30);
  noise(sfxBus, 0.2, 0.1, now + 0.02, 3200, "bandpass", 0.9);
  noise(sfxBus, 0.16, 0.07, now + 0.09, 6000, "highpass", 0.6);
  for (let i = 0; i < 4; i++) tone(sfxBus, 1400 - i * 260, 0.09, "triangle", 0.035, now + 0.1 + i * 0.05, -120);
}

let previewCount = 0;

/** Short preview blip when adjusting the SFX volume slider. */
export function playPreview() {
  previewCount += 1;
  if (!sfxOn() || !ctx || !sfxBus) return;
  const now = ctx.currentTime;
  [784, 1046, 1318].forEach((f, i) => tone(sfxBus!, f, 0.12, "triangle", 0.055, now + i * 0.055));
  noise(sfxBus, 0.08, 0.03, now + 0.05, 5200, "highpass", 0.6);
}

/** Debug/verification snapshot of the mixer graph (no secrets). */
export function getAudioDebug() {
  return {
    ctxState: ctx?.state ?? "none",
    ctxTime: ctx?.currentTime ?? null,
    hasLimiter: Boolean(limiter),
    masterGain: masterBus?.gain.value ?? null,
    sfxGain: sfxBus?.gain.value ?? null,
    bgmGain: bgmBus?.gain.value ?? null,
    voiceGain: voiceBus?.gain.value ?? null,
    previewCount,
    sfxLog: getSfxLog(),
    pageHidden,
    suspendByHidden,
    lifecycleBound,
    lifecycleEvents,
    lifecycleLast,
    lifecycleGain: lifecycleGain?.gain.value ?? null,
    bgmMode: bgmFile.loaded ? "file" : bgmFile.failed ? "procedural-fallback" : bgmFile.loading ? "loading" : "procedural",
    bgmFiles: {
      loaded: bgmFile.loaded,
      failed: bgmFile.failed,
      loading: bgmFile.loading,
      raceDuration: bgmFile.buffers.race?.duration ?? null,
      feverDuration: bgmFile.buffers.fever?.duration ?? null,
      active: bgmFile.active,
      crossfades: bgmFile.crossfades,
      raceGain: bgmFile.gains.race?.gain.value ?? null,
      feverGain: bgmFile.gains.fever?.gain.value ?? null,
      raceRate: bgmFile.rates.race,
      feverRate: bgmFile.rates.fever,
      combo: bgmFile.combo,
      tracks: BGM_TRACKS,
    },
  };
}

export function setFever(on: boolean) {
  feverMode = on;
  if (bgmFileReady() && ctx) {
    const prev = bgmFile.active;
    applyBgmFileMix(ctx.currentTime, 0.42);
    if (bgmFile.active !== prev) bgmFile.crossfades += 1;
  }
}

function stepDur() {
  return (
    0.135 -
    drive * 0.022 -
    musicHeat * 0.006 -
    (musicTheme === 2 ? 0.004 : 0) -
    (feverMode ? 0.022 : 0)
  );
}

function scheduleStep(when: number, index: number) {
  if (!ctx || !bgmBus || !getSettings().bgm) return;
  const i = index % 32;
  const beat = i % 16;
  const chord = PROG[Math.floor(i / 8) % PROG.length]!;
  const pitch = THEME_PITCH[musicTheme] ?? 1;
  const root = chord.root * pitch;
  const fever = feverMode;

  /* drums */
  if (KICK_PATTERN[beat]) kick(when, fever ? 1.1 : 1);
  if (fever && beat % 4 === 2) kick(when, 0.55);
  if (SNARE_PATTERN[beat]) {
    snare(when);
    if (musicHeat >= 2 || fever) clap(when);
  }
  if (fever) {
    hat(when, beat % 4 === 2);
    if (beat % 2 === 1) hat(when, false);
  } else if (musicHeat >= 1) {
    if (beat % 2 === 0) hat(when, beat % 4 === 2);
    if (musicHeat >= 2 && beat % 2 === 1) hat(when, false);
  } else if (beat % 2 === 0) {
    hat(when, beat === 6 || beat === 14 || musicTheme === 2);
  }

  /* punchy bass (8th notes with octave pops) */
  if (BASS_PATTERN[i % 8]) {
    const oct = i % 8 === 3 || i % 8 === 6 ? 2 : 1;
    tone(bgmBus, root * oct, 0.11, "sawtooth", 0.075 + musicHeat * 0.01 + (fever ? 0.015 : 0), when);
    tone(bgmBus, root * oct * 0.5, 0.13, "square", 0.036, when);
    if (musicHeat >= 2 || fever) tone(bgmBus, root * oct * 2, 0.075, "square", 0.022, when);
  }

  /* melody lead */
  const seq = LEAD_SEQ[i];
  if (seq !== undefined && seq >= 0) {
    const semi = chord.chord[seq] ?? 0;
    const freq = root * 8 * Math.pow(2, semi / 12);
    tone(bgmBus, freq, 0.11, "square", 0.022 + drive * 0.012 + musicHeat * 0.007, when);
    tone(bgmBus, freq * 0.5, 0.12, "triangle", 0.02 + musicHeat * 0.004, when);
    if (drive > 0.45 || musicHeat >= 1) {
      tone(bgmBus, freq * (musicHeat >= 3 ? 2 : 1.003), 0.1, "sawtooth", 0.013, when);
    }
  }

  /* combo 3+: extra percussion + arp sparkle */
  if (musicHeat >= 2 && beat % 4 === 0) tone(bgmBus, root * 16, 0.07, "square", 0.018, when);
  if (musicHeat >= 3 && i % 2 === 0) {
    const semi = chord.chord[(i / 2) % 4] ?? 0;
    tone(bgmBus, root * 8 * Math.pow(2, semi / 12) * 2, 0.06, "triangle", 0.016, when);
  }

  /* FEVER: blazing 16th arpeggio + supersaw octave lead + extra crashes */
  if (fever) {
    const semi = chord.chord[i % 4] ?? 0;
    const arp = root * 8 * Math.pow(2, (semi + (i % 8 >= 4 ? 12 : 0)) / 12);
    tone(bgmBus, arp * 2, 0.075, "sawtooth", 0.028, when);
    tone(bgmBus, arp * 2.006, 0.075, "square", 0.014, when);
    if (seq !== undefined && seq >= 0) {
      const freq = root * 16 * Math.pow(2, (chord.chord[seq] ?? 0) / 12);
      tone(bgmBus, freq, 0.09, "square", 0.016, when);
    }
    if (beat === 0) crash(when);
  }
}

function tickBgm() {
  if (!ctx) return;
  /* page in background: the context is suspended — do not schedule notes */
  if (pageHidden) {
    bgmTimer = window.setTimeout(tickBgm, 250);
    return;
  }
  /* v5: the two original MP3 tracks take over; the old procedural synth only
     runs while the files are absent (loading) or if they failed to load */
  if (!bgmFile.loading && !bgmFile.loaded) {
    if (nextAt === 0) nextAt = ctx.currentTime + 0.05;
    while (nextAt < ctx.currentTime + 0.25) {
      scheduleStep(nextAt, step);
      step += 1;
      nextAt += stepDur();
    }
  } else if (nextAt !== 0 && bgmFile.loaded) {
    nextAt = 0;
  }
  /* duck the BGM slightly while a cheer / combo-grade voice line is playing */
  if (bgmDuck) {
    const ducked = nowSec() < Math.max(activeVoiceUntil, activeComboUntil) ? 0.4 : 1;
    bgmDuck.gain.setTargetAtTime(ducked, ctx.currentTime, 0.045);
  }
  bgmTimer = window.setTimeout(tickBgm, 60);
}

export function startBgm() {
  void ensure();
  preloadBgmFiles();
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
  if (!on || !getSettings().sfx || getSettings().muted || pageHidden) {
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
