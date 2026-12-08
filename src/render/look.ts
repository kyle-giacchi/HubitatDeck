import type { GlobalSettings } from "../hubitat/types";
import { setThresholdTuning, type TemperatureUnit } from "./style";

/** The global settings that change how keys draw. No device or status event
 *  fires for them, so every Key Binding watches here. Read `look` at draw time. */
export let look: { accentColor?: string; temperatureUnit?: TemperatureUnit } = {};

/** Compared as text: the panel rewrites the whole thresholds object on every
 *  save, and only "would a key draw differently" matters. */
let applied = JSON.stringify([undefined, undefined, {}]);
const listeners = new Set<() => void>();

export function applyLook(settings: GlobalSettings): void {
  const accentColor = settings.defaultOnStateAccentColor;
  const temperatureUnit = settings.temperatureUnit || undefined;
  const next = JSON.stringify([accentColor, temperatureUnit, settings.thresholds ?? {}]);
  if (next === applied) return;
  applied = next;
  look = { accentColor, temperatureUnit };
  setThresholdTuning(settings.thresholds);
  // A copy: a listener re-subscribes, and a live Set would visit it forever.
  for (const listener of [...listeners]) listener();
}

export function onLook(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
