import type { Device } from "../hubitat/types";

/** Commands we render UI for, grouped by the capability that unlocks them.
 *  Anything a device reports but that is not listed here (configure, refresh,
 *  ping, and driver-specific extras) is deliberately not offered. */
const CAPABILITY_COMMANDS: Array<{ capability: string; commands: string[] }> = [
  { capability: "Switch", commands: ["on", "off", "toggle"] },
  { capability: "Lock", commands: ["lock", "unlock", "toggle"] },
  { capability: "SwitchLevel", commands: ["setLevel"] },
  { capability: "ColorControl", commands: ["setHue", "setSaturation", "setColor"] },
  { capability: "ColorTemperature", commands: ["setColorTemperature"] },
  { capability: "Thermostat", commands: ["setHeatingSetpoint", "setCoolingSetpoint"] },
  { capability: "ThermostatHeatingSetpoint", commands: ["setHeatingSetpoint"] },
  { capability: "ThermostatCoolingSetpoint", commands: ["setCoolingSetpoint"] },
  { capability: "WindowShade", commands: ["open", "close", "setPosition"] },
  { capability: "Valve", commands: ["open", "close"] },
];

/** "toggle" is ours, not Hubitat's, so it is never in device.commands. */
const SYNTHETIC = new Set(["toggle"]);

/** What the Value field means for a command. `/devices/all` does not report
 *  parameter types, and the command list above is curated anyway, so this table
 *  is the source for both — the property inspector (which decides whether to
 *  show a Value box at all and what to hint) and `clamp` (which decides what
 *  the hub will actually accept). A command absent from this table takes no
 *  argument, and a Value typed for one is silently discarded by the hub. */
export type CommandArg = { min: number; max: number } | { placeholder: string };

const COMMAND_ARGS: Record<string, CommandArg> = {
  // Hubitat's percentage scale, hue and saturation included — not 0-360 / 0-1.
  setLevel: { min: 0, max: 100 },
  setPosition: { min: 0, max: 100 },
  setHue: { min: 0, max: 100 },
  setSaturation: { min: 0, max: 100 },
  setColorTemperature: { min: 2000, max: 6500 },
  // Setpoints are in the hub's own unit, so there is no range to clamp to:
  // 68 is a sane room in Fahrenheit and a sauna in Celsius.
  setHeatingSetpoint: { placeholder: "e.g. 68" },
  setCoolingSetpoint: { placeholder: "e.g. 74" },
  setColor: { placeholder: '{"hue":50,"saturation":100,"level":80}' },
};

/** `undefined` means the command takes no argument. */
export function commandArg(command: string | undefined): CommandArg | undefined {
  return command ? COMMAND_ARGS[command] : undefined;
}

export function commandsFor(device: Device): string[] {
  const available = new Set(device.commands);
  const result: string[] = [];

  for (const { capability, commands } of CAPABILITY_COMMANDS) {
    if (!device.capabilities.includes(capability)) continue;
    for (const command of commands) {
      if (result.includes(command)) continue;
      if (SYNTHETIC.has(command) || available.has(command)) result.push(command);
    }
  }
  return result;
}

export function toggleCommand(device: Device): string | undefined {
  if (device.capabilities.includes("Switch")) {
    return device.attributes.switch === "on" ? "off" : "on";
  }
  if (device.capabilities.includes("Lock")) {
    return device.attributes.lock === "locked" ? "unlock" : "lock";
  }
  return undefined;
}

/** Next value above `current`, wrapping to the first. Used by tapBehavior "cycle". */
export function nextCycleValue(values: number[], current: number | undefined): number {
  if (values.length === 0) return current ?? 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (current === undefined) return sorted[0];
  return sorted.find((v) => v > current) ?? sorted[0];
}
