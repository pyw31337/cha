let ctx: AudioContext | null = null;
let engine: OscillatorNode | null = null;
let engineGain: GainNode | null = null;

export function unlockAudio() {
  if (typeof window === "undefined") return;
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

export function blip(freq: number, dur = 0.08, type: OscillatorType = "square", gain = 0.04) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + dur);
}

export function setEngine(speed: number, on: boolean) {
  if (!ctx) return;
  if (!on) {
    if (engineGain) engineGain.gain.value = 0;
    return;
  }
  if (!engine || !engineGain) {
    engine = ctx.createOscillator();
    engine.type = "sawtooth";
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engine.connect(engineGain);
    engineGain.connect(ctx.destination);
    engine.start();
  }
  engine.frequency.value = 46 + speed * 1.7;
  engineGain.gain.value = 0.016;
}
