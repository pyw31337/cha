/**
 * Node loader entry for the headless balance simulation.
 * Usage: node --import ./scripts/sim-loader.mjs scripts/sim-100-runs.ts
 * Registers a resolve hook that maps the `@/` Vite alias to src/*.ts, so the
 * simulation imports the real game engine (Sim) without a bundler.
 */
import { register } from "node:module";

register("./sim-resolve-hook.mjs", import.meta.url);
