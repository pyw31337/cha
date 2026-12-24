import { blip, playCrash, setEngine } from "@/game/audio";
import { useHud, type Floater, type Phase } from "@/game/store";

export const LANE_W = 2.45;
const LANES = [-2, -1, 0, 1, 2];

export type ActorKind = "car" | "truck" | "barrier" | "fuel" | "coin" | "box" | "stripe" | "oil";

export type Actor = {
  alive: boolean;
  kind: ActorKind;
  lane: number;
  z: number;
  color: number;
  scored: boolean;
  flip: number;
};

export type Spark = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
};

function readBest() {
  if (typeof window === "undefined") return 0;
  try {
    return Number(localStorage.getItem("inkrush-best") || 0) || 0;
  } catch {
    return 0;
  }
}

export class Sim {
  status: Phase = "menu";
  x = 0;
  y = 0;
  vy = 0;
  lane = 0;
  laneCooldown = 0;
  speed = 0;
  distance = 0;
  fuel = 100;
  combo = 0;
  best = readBest();
  shake = 0;
  visualYaw = 0;
  wreck = 0;
  steer = 0;
  boost = 0;
  rush = 0;
  slip = false;
  scroll = 0;
  callout = "";
  gold = 0;
  turbo = 2;
  points = 0;
  passes = 0;
  wantTurbo = false;
  driftT = 0;
  driftDir = 0;
  keys = new Set<string>();
  actors: Actor[] = Array.from({ length: 22 }, () => ({
    alive: false,
    kind: "car" as const,
    lane: 0,
    z: 40,
    color: 0,
    scored: false,
    flip: 0,
  }));
  sparks: Spark[] = Array.from({ length: 64 }, () => ({
    x: 0,
    y: -99,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
  }));
  floaters: Floater[] = [];

  private jumpHeld = false;
  private nextSpawn = 22;
  private nextCp = 420;
  private calloutLife = 0;
  private hudT = 0;
  private sparkCursor = 0;
  private floaterId = 1;
  private turboLock = 0;
  private checkpoints = 0;

  scoreValue() {
    return Math.floor(this.distance * 18) + this.points;
  }

  kmValue() {
    return this.distance / 12;
  }

  start() {
    for (const actor of this.actors) {
      actor.alive = false;
      actor.flip = 0;
    }
    this.status = "play";
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.lane = 0;
    this.laneCooldown = 0;
    this.speed = 22;
    this.distance = 0;
    this.fuel = 100;
    this.combo = 0;
    this.boost = 0;
    this.rush = 0;
    this.slip = false;
    this.scroll = 0;
    this.visualYaw = 0;
    this.wreck = 0;
    this.steer = 0;
    this.shake = 0;
    this.callout = "";
    this.gold = 0;
    this.turbo = 2;
    this.points = 0;
    this.passes = 0;
    this.wantTurbo = false;
    this.driftT = 0;
    this.driftDir = 0;
    this.calloutLife = 0;
    this.nextSpawn = 26;
    this.nextCp = 420;
    this.checkpoints = 0;
    this.turboLock = 0;
    this.floaters = [];
    this.jumpHeld = this.keys.has("KeyW") || this.keys.has("Space") || this.keys.has("ArrowUp");
    this.seedRoad();
    this.pushHud(true);
  }

  step(dt: number) {
    this.decayCallout(dt);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.stepSparks(dt);
    this.stepFloaters(dt);

    if (this.status !== "play") {
      this.speed = 0;
      this.slip = false;
      setEngine(0, false);
      this.pushHud(false, dt);
      return;
    }

    const cruise = Math.min(58, 34 + this.distance * 0.01);
    this.slip = this.detectSlip();
    let target = cruise;
    if (this.rush > 0) target *= 1.28;
    if (this.slip) target *= 1.16;
    if (this.boost > 0) target = Math.max(target * 1.2, 44);
    this.speed += (target - this.speed) * (1 - Math.exp(-2.4 * dt));
    if (this.boost > 0) this.boost -= dt;
    if (this.rush > 0) this.rush -= dt;
    if (this.turboLock > 0) this.turboLock -= dt;
    setEngine(this.speed, true);
    this.tryTurbo();

    const steer = this.driftT > 0 ? 0 : this.readSteer();
    this.steer = steer;
    const targetYaw = steer * 0.7;
    this.visualYaw += (targetYaw - this.visualYaw) * (1 - Math.exp(-12 * dt));

    if (this.laneCooldown > 0) this.laneCooldown -= dt;
    else if (this.driftT <= 0 && steer > 0.4 && this.lane > -2) {
      this.lane -= 1;
      this.laneCooldown = 0.13;
    } else if (this.driftT <= 0 && steer < -0.4 && this.lane < 2) {
      this.lane += 1;
      this.laneCooldown = 0.13;
    }

    const targetX = this.lane * LANE_W;
    this.x += (targetX - this.x) * (1 - Math.exp(-14 * dt));
    if (this.driftT > 0) {
      this.driftT -= dt;
      this.x += this.driftDir * LANE_W * 1.7 * dt;
    }

    const jumpDown = this.keys.has("Space") || this.keys.has("ArrowUp") || this.keys.has("KeyW");
    if (jumpDown && !this.jumpHeld && this.y <= 0.08) {
      this.vy = 8.2;
      blip(620, 0.05, "square", 0.03);
    }
    this.jumpHeld = jumpDown;
    this.vy -= 22 * dt;
    this.y += this.vy * dt;
    if (this.y <= 0) {
      this.y = 0;
      this.vy = 0;
    }

    const burn = this.boost > 0 ? 1.35 : this.slip ? 0.85 : 1;
    this.fuel -= dt * (1.35 + this.speed * 0.028) * burn;
    if (this.fuel <= 0) {
      this.fuel = 0;
      this.gameOver();
      return;
    }

    const dist = this.speed * dt;
    this.distance += dist;
    this.scroll += dist;
    if (this.wreck > 0) this.wreck = Math.max(0, this.wreck - dt);
    for (const actor of this.actors) {
      if (actor.flip <= 0) continue;
      actor.flip -= dt;
      actor.z += dist * 0.4;
      if (actor.flip <= 0) actor.alive = false;
    }

    const steps = Math.max(1, Math.ceil(dist / 0.65));
    const step = dist / steps;
    for (let s = 0; s < steps; s++) {
      for (const actor of this.actors) {
        if (!actor.alive || actor.flip > 0) continue;
        actor.z += step;
        this.collide(actor);
        if (this.status !== "play") return;
        if (actor.alive && actor.z > 2.2) {
          if ((actor.kind === "car" || actor.kind === "truck") && !actor.scored) {
            this.awardPass(actor);
          }
          actor.alive = false;
        }
      }
    }

    if (this.distance >= this.nextCp) {
      this.checkpoints += 1;
      this.fuel = Math.min(100, this.fuel + 24);
      this.points += 600;
      this.floater("600", 0);
      this.popCallout("체크포인트");
      blip(880, 0.1, "square", 0.04);
      this.nextCp += 420;
    }

    if (this.distance >= this.nextSpawn) {
      this.spawnGroup();
      const spacing = Math.max(16, 28 - this.speed * 0.22);
      this.nextSpawn = this.distance + spacing;
    }

    this.pushHud(false, dt);
  }

  private detectSlip() {
    for (const actor of this.actors) {
      if (!actor.alive) continue;
      if (actor.kind !== "car" && actor.kind !== "truck") continue;
      if (actor.lane !== this.lane) continue;
      if (actor.z < -15 || actor.z > -3.4) continue;
      return true;
    }
    return false;
  }

  private tryTurbo() {
    const pressed = this.wantTurbo;
    this.wantTurbo = false;
    if (!pressed || this.turbo <= 0 || this.turboLock > 0) return;
    this.turbo -= 1;
    this.turboLock = 0.35;
    this.rush = 1.5;
    this.speed = Math.max(this.speed, 38);
    this.floater("TURBO", 0);
    this.burst(this.x, 0.6, 0.4);
    blip(220, 0.12, "sawtooth", 0.05);
  }

  private readSteer() {
    let steer = 0;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) steer += 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) steer -= 1;
    return Math.max(-1, Math.min(1, steer));
  }

  private collide(actor: Actor) {
    const ax = actor.lane * LANE_W;
    const wide = actor.kind === "truck" ? 0.72 : actor.kind === "stripe" ? 0.7 : 0.55;
    if (Math.abs(ax - this.x) > LANE_W * wide) return;

    if (actor.kind === "coin") {
      if (actor.z < -0.8 || actor.z > 1.1) return;
      actor.alive = false;
      this.gold += 1;
      this.points += 10;
      this.floater("10", (actor.lane / 2) * 0.4);
      blip(980, 0.04, "square", 0.03);
      return;
    }
    if (actor.kind === "fuel") {
      if (actor.z < -0.9 || actor.z > 1.1) return;
      actor.alive = false;
      this.fuel = Math.min(100, this.fuel + 28);
      this.floater("연료", 0);
      this.burst(this.x, 0.7, 0);
      blip(760, 0.07, "square", 0.04);
      return;
    }
    if (actor.kind === "box") {
      if (actor.z < -0.9 || actor.z > 1.1) return;
      actor.alive = false;
      if (Math.random() < 0.55 && this.turbo < 5) {
        this.turbo += 1;
        this.floater("터보", 0);
      } else {
        this.boost = 4.2;
        this.floater("750", 0);
        this.popCallout("부스터");
      }
      this.burst(this.x, 0.9, 0);
      blip(180, 0.14, "sawtooth", 0.045);
      return;
    }
    if (actor.kind === "stripe") {
      if (actor.z < -1.2 || actor.z > 1.4) return;
      actor.alive = false;
      this.rush = Math.max(this.rush, 2.1);
      this.floater("가속", 0);
      blip(540, 0.06, "square", 0.03);
      return;
    }
    if (actor.kind === "oil") {
      if (actor.z < -0.6 || actor.z > 0.8) return;
      actor.alive = false;
      this.driftT = 0.55;
      this.driftDir = Math.random() < 0.5 ? -1 : 1;
      this.floater("미끄러짐", 0);
      return;
    }

    if (actor.z < -1.6 || actor.z > 1.35) return;
    if (actor.scored) return;

    if (this.boost > 0) {
      this.destroy(actor, 750);
      return;
    }
    const need = actor.kind === "barrier" ? 0.85 : actor.kind === "car" ? 1.25 : 1.85;
    if (this.y >= need) {
      this.destroy(actor, actor.kind === "truck" ? 900 : 600);
      return;
    }

    actor.scored = true;
    this.wreck = 0.72;
    if (actor.kind === "car" || actor.kind === "truck") actor.flip = 0.72;
    else actor.alive = false;
    const hit = actor.kind === "truck" ? 26 : actor.kind === "barrier" ? 12 : 16;
    this.fuel = Math.max(0, this.fuel - hit);
    this.speed = Math.min(this.speed, 9);
    this.combo = 0;
    this.shake = 0.7;
    this.burst(this.x, 0.5, 0);
    this.popCallout("충돌");
    playCrash();
    blip(90, 0.16, "sawtooth", 0.05);
    if (this.fuel <= 0) this.gameOver();
  }

  private destroy(actor: Actor, pts: number) {
    actor.alive = false;
    actor.scored = true;
    this.points += pts;
    this.combo += 1;
    this.passes += 1;
    this.floater(String(pts), (actor.lane / 2) * 0.45);
    this.burst(actor.lane * LANE_W, 0.8, actor.z);
    blip(700, 0.05, "square", 0.035);
  }

  private awardPass(actor: Actor) {
    actor.scored = true;
    this.combo += 1;
    this.passes += 1;
    const pts = 40 + this.combo * 15;
    this.points += pts;
    this.floater(String(pts), (actor.lane / 2) * 0.5);
    if (this.combo % 5 === 0) this.popCallout(`${this.combo} 콤보`);
  }

  private seedRoad() {
    const pack: { kind: ActorKind; lane: number; z: number; color?: number }[] = [
      { kind: "car", lane: 0, z: -16, color: 0 },
      { kind: "car", lane: 2, z: -20, color: 1 },
      { kind: "truck", lane: -2, z: -26 },
      { kind: "coin", lane: 1, z: -14 },
      { kind: "stripe", lane: -1, z: -18 },
      { kind: "car", lane: 1, z: -34, color: 2 },
      { kind: "fuel", lane: -1, z: -30 },
      { kind: "box", lane: 2, z: -38 },
      { kind: "car", lane: -1, z: -46, color: 3 },
      { kind: "truck", lane: 0, z: -54 },
      { kind: "car", lane: 2, z: -58, color: 4 },
    ];
    for (const item of pack) this.placeAt(item.kind, item.lane, item.z, item.color ?? 0);
  }

  private placeAt(kind: ActorKind, lane: number, z: number, color = 0) {
    const actor = this.actors.find((item) => !item.alive);
    if (!actor) return;
    actor.alive = true;
    actor.kind = kind;
    actor.lane = lane;
    actor.z = z;
    actor.color = color;
    actor.scored = false;
    actor.flip = 0;
  }

  private spawnGroup() {
    const lanes = [...LANES];
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const swap = lanes[i];
      lanes[i] = lanes[j] ?? 0;
      lanes[j] = swap ?? 0;
    }
    const solids = this.speed > 30 ? 3 : Math.random() < 0.45 ? 1 : 2;
    const z = -46 - this.speed * 0.2;
    let used = 0;
    for (let i = 0; i < solids; i++) {
      const lane = lanes[used];
      used += 1;
      if (lane === undefined) break;
      const roll = Math.random();
      const kind: ActorKind = roll < 0.14 ? "barrier" : roll < 0.34 ? "truck" : "car";
      this.placeAt(kind, lane, z, Math.floor(Math.random() * 5));
    }

    const open = lanes.slice(used);
    for (const lane of open) {
      const roll = Math.random();
      if (roll < 0.42) this.placeAt("coin", lane, z + 4);
      else if (roll < 0.55) this.placeAt("fuel", lane, z);
      else if (roll < 0.66) this.placeAt("box", lane, z);
      else if (roll < 0.8) this.placeAt("stripe", lane, z + 2);
      else if (roll < 0.9 && this.checkpoints >= 2) this.placeAt("oil", lane, z);
    }
  }

  private burst(x: number, y: number, z: number) {
    for (let i = 0; i < 10; i++) {
      const spark = this.sparks[this.sparkCursor % this.sparks.length];
      this.sparkCursor += 1;
      if (!spark) continue;
      spark.x = x;
      spark.y = y;
      spark.z = z;
      spark.vx = (Math.random() - 0.5) * 8;
      spark.vy = 2 + Math.random() * 6;
      spark.vz = (Math.random() - 0.5) * 4;
      spark.life = 0.4;
    }
  }

  private floater(text: string, x: number) {
    this.floaters.push({ id: this.floaterId++, text, life: 0.85, x });
    if (this.floaters.length > 8) this.floaters.shift();
  }

  private stepFloaters(dt: number) {
    for (const floater of this.floaters) floater.life -= dt;
    if (this.floaters.some((floater) => floater.life <= 0)) {
      this.floaters = this.floaters.filter((floater) => floater.life > 0);
    }
  }

  private stepSparks(dt: number) {
    const wind = this.status === "play" ? this.speed : 0;
    for (const spark of this.sparks) {
      if (spark.life <= 0) continue;
      spark.life -= dt;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.z += spark.vz * dt + wind * dt;
      spark.vy -= 9 * dt;
    }
  }

  private popCallout(text: string) {
    this.callout = text;
    this.calloutLife = 0.7;
    this.pushHud(true);
  }

  private decayCallout(dt: number) {
    if (this.calloutLife <= 0) return;
    this.calloutLife -= dt;
    if (this.calloutLife <= 0) {
      this.callout = "";
      this.pushHud(true);
    }
  }

  private goalText() {
    if (this.gold < 8) return `코인 ${8 - this.gold}`;
    if (this.passes < 12) return `추월 ${12 - this.passes}`;
    const left = Math.max(0, Math.ceil((this.nextCp - this.distance) / 12));
    return `체크 ${left}km`;
  }

  private gameOver() {
    if (this.status !== "play") return;
    this.status = "over";
    this.speed = 0;
    this.slip = false;
    this.shake = 0.9;
    const score = this.scoreValue();
    if (score > this.best) {
      this.best = score;
      try {
        localStorage.setItem("inkrush-best", String(score));
      } catch {
        /* ignore quota */
      }
    }
    blip(70, 0.28, "sawtooth", 0.05);
    setEngine(0, false);
    this.pushHud(true);
  }

  private pushHud(force: boolean, dt = 0) {
    this.hudT += dt;
    if (!force && this.hudT < 0.08) return;
    this.hudT = 0;
    useHud.getState().set({
      phase: this.status,
      score: this.scoreValue(),
      best: this.best,
      fuel: Math.max(0, this.fuel),
      combo: this.combo,
      speed: this.speed,
      callout: this.callout,
      km: this.kmValue(),
      gold: this.gold,
      turbo: this.turbo,
      slip: this.slip,
      boosting: this.boost > 0,
      goal: this.goalText(),
      floaters: this.floaters.map((floater) => ({ ...floater })),
    });
  }
}

export const sim = new Sim();

export function installControls() {
  const down = (event: KeyboardEvent) => {
    if (event.repeat && (event.code === "KeyQ" || event.code === "ShiftLeft")) return;
    sim.keys.add(event.code);
    if (event.code === "KeyQ" || event.code === "ShiftLeft") sim.wantTurbo = true;
    if (event.code === "Space" || event.code.startsWith("Arrow")) event.preventDefault();
  };
  const up = (event: KeyboardEvent) => {
    sim.keys.delete(event.code);
  };
  const clear = () => sim.keys.clear();
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);

  window.__controlsTest = {
    getYaw: () => sim.visualYaw,
    getSpeed: () => sim.speed,
    setKeys: (codes: string[]) => {
      sim.keys.clear();
      for (const code of codes) sim.keys.add(code);
    },
  };

  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", clear);
    document.removeEventListener("visibilitychange", clear);
    delete window.__controlsTest;
  };
}

declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      setKeys: (codes: string[]) => void;
    };
  }
}
