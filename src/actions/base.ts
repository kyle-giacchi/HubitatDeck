import { commandsFor, defaultPressCommand, toggleCommand } from "../hubitat/commands";
import type { CommandArgSpec, Device, DeviceDetails } from "../hubitat/types";

export { commandsFor, defaultPressCommand, toggleCommand };

/** The commands worth putting in front of a user first, grouped by the
 *  capability that makes them relevant. This table no longer decides what is
 *  *offered* — the hub's own command list does that — it decides what lands in
 *  the "Common" group and in what order. */
const CAPABILITY_COMMANDS: Array<{ capability: string; commands: string[] }> = [
  { capability: "Switch", commands: ["on", "off", "toggle"] },
  { capability: "Lock", commands: ["lock", "unlock", "toggle"] },
  { capability: "SwitchLevel", commands: ["setLevel"] },
  { capability: "ColorControl", commands: ["setHue", "setSaturation", "setColor"] },
  { capability: "ColorTemperature", commands: ["setColorTemperature"] },
  {
    capability: "Thermostat",
    commands: ["setHeatingSetpoint", "setCoolingSetpoint", "setThermostatMode", "setThermostatFanMode"],
  },
  { capability: "ThermostatHeatingSetpoint", commands: ["setHeatingSetpoint"] },
  { capability: "ThermostatCoolingSetpoint", commands: ["setCoolingSetpoint"] },
  { capability: "ThermostatMode", commands: ["setThermostatMode"] },
  { capability: "ThermostatFanMode", commands: ["setThermostatFanMode"] },
  { capability: "WindowShade", commands: ["open", "close", "setPosition"] },
  // A blind driver usually reports WindowShade too, but not always — without
  // its own entry a WindowBlind-only device has an empty "Common" group.
  // setTiltLevel is the one thing a blind has that a shade does not.
  { capability: "WindowBlind", commands: ["open", "close", "setPosition", "setTiltLevel"] },
  { capability: "Valve", commands: ["open", "close"] },
  // Two of the three most common actuators after lights, and both landed under
  // "More" — the group that reads as "we don't know what this is".
  { capability: "GarageDoorControl", commands: ["open", "close"] },
  { capability: "DoorControl", commands: ["open", "close"] },
  { capability: "FanControl", commands: ["setSpeed", "cycleSpeed"] },
  { capability: "AudioVolume", commands: ["setVolume", "volumeUp", "volumeDown", "mute", "unmute"] },
  { capability: "MusicPlayer", commands: ["play", "pause", "stop", "nextTrack", "previousTrack"] },
  // Last: a Scene Activator and most multi-button remotes report PushableButton
  // alongside the capability they were bought for, the same reasoning that
  // seats it low in glyph.ts's BY_CAPABILITY.
  { capability: "PushableButton", commands: ["push"] },
];

/** Plumbing every driver inherits. Offered, but out of the way: a `refresh`
 *  key for a sleepy Z-Wave sensor is a legitimate thing to build. */
const ADVANCED = ["configure", "refresh", "ping", "initialize", "poll"];

export type CommandGroup = "Common" | "More" | "Advanced Options";
const GROUP_ORDER: CommandGroup[] = ["Common", "More", "Advanced Options"];

export type CommandOption = { value: string; label: string; group: CommandGroup };

/** Driver command names are the API's, not a user's: `setColorTemperature`,
 *  `setThermostatFanMode`. Only the ones whose de-camelCased form still reads
 *  badly, or that mean something a user would not guess, need an entry — the
 *  fallback handles the rest. */
const COMMAND_LABELS: Record<string, string> = {
  on: "On",
  off: "Off",
  toggle: "Toggle",
  setLevel: "Set Brightness",
  setPosition: "Set Position",
  setTiltLevel: "Set Tilt",
  setHue: "Set Hue",
  setSaturation: "Set Saturation",
  setColor: "Set Color",
  setColorTemperature: "Set Color Temperature",
  setHeatingSetpoint: "Set Heating Setpoint",
  setCoolingSetpoint: "Set Cooling Setpoint",
  setThermostatMode: "Set Thermostat Mode",
  setThermostatFanMode: "Set Fan Mode",
  setSpeed: "Set Fan Speed",
  cycleSpeed: "Cycle Fan Speed",
  setVolume: "Set Volume",
  volumeUp: "Volume Up",
  volumeDown: "Volume Down",
  nextTrack: "Next Track",
  previousTrack: "Previous Track",
  push: "Push Button",
  // Plumbing: keep the driver's own word, so a user matching this against
  // Hubitat's device page finds the same name.
  configure: "Configure",
  refresh: "Refresh",
  ping: "Ping",
  initialize: "Initialize",
  poll: "Poll",
};

/** `setFooBar` -> `Set Foo Bar`. Every driver command is camelCase, so this is
 *  a decent answer for the ones no table can anticipate. */
export function commandLabel(command: string): string {
  const known = COMMAND_LABELS[command];
  if (known) return known;
  const spaced = command.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** What the Value field means for a command.
 *
 *  `{min,max}` is ours and only ours: `/devices/{id}/commands` reports argument
 *  names and types but never a range, so these are the numbers `clamp` enforces
 *  and the panel promises. `{values}` and `{placeholder}` can come from either
 *  source.
 *
 *  `color` is not a fourth kind: it is free text *plus* a swatch, so the
 *  placeholder stays the hint for the field half of the pair. */
export type CommandArg =
  | { min: number; max: number }
  | { placeholder: string; color?: true }
  | { values: string[] };

const COMMAND_ARGS: Record<string, CommandArg> = {
  // Hubitat's percentage scale, hue and saturation included — not 0-360 / 0-1.
  setLevel: { min: 0, max: 100 },
  setPosition: { min: 0, max: 100 },
  setTiltLevel: { min: 0, max: 100 },
  setHue: { min: 0, max: 100 },
  setSaturation: { min: 0, max: 100 },
  setColorTemperature: { min: 2000, max: 6500 },
  setVolume: { min: 0, max: 100 },
  // Setpoints are in the hub's own unit, so there is no range to clamp to:
  // 68 is a sane room in Fahrenheit and a sauna in Celsius.
  setHeatingSetpoint: { placeholder: "e.g. 68" },
  setCoolingSetpoint: { placeholder: "e.g. 74" },
  // The panel pairs this with a colour picker and stores its hex; the hub gets
  // the hue/saturation/level map, built in device-control.ts.
  setColor: { placeholder: "#rrggbb", color: true },
};

/** `undefined` means the command takes no argument.
 *
 *  Curated knowledge wins: only COMMAND_ARGS carries ranges. Without `details`
 *  — the hub is down, or the fetch has not landed — this degrades to exactly
 *  the curated-table-only behaviour it had before hub discovery existed.
 *
 *  ponytail: first declared argument only. setLevel(level, duration) and
 *  setColorTemperature(temp, level, duration) lose their trailing optional
 *  args; supporting them needs array-valued `value`/`longPressValue` settings
 *  and a variable number of panel inputs. Build it if anyone asks. */
export function commandArg(
  command: string | undefined,
  details?: DeviceDetails,
): CommandArg | undefined {
  if (!command) return undefined;

  const curated = COMMAND_ARGS[command];
  if (curated) return curated;

  const spec: CommandArgSpec | undefined = details?.commands.find((c) => c.command === command)
    ?.args[0];
  if (!spec) return undefined;

  if (spec.type === "ENUM") {
    const values = details?.enums[attributeForCommand(command)];
    if (values && values.length > 0) return { values };
  }
  return { placeholder: spec.name || spec.type.toLowerCase() };
}

/** The commands CAPABILITY_COMMANDS promotes for this device, in declaration
 *  order. May name commands the device does not actually report; callers only
 *  ask about commands it does. */
function commonCommands(device: Device): string[] {
  const common = new Set<string>();
  for (const { capability, commands } of CAPABILITY_COMMANDS) {
    if (!device.capabilities.includes(capability)) continue;
    for (const command of commands) common.add(command);
  }
  return [...common];
}

export function commandOptions(device: Device): CommandOption[] {
  const common = commonCommands(device);
  const groupOf = (command: string): CommandGroup =>
    common.includes(command) ? "Common" : ADVANCED.includes(command) ? "Advanced Options" : "More";

  return commandsFor(device)
    .map((command) => ({ value: command, label: commandLabel(command), group: groupOf(command) }))
    .sort((a, b) => {
      if (a.group !== b.group) return GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group);
      // Common keeps the curated order; the rest have no meaningful one.
      return a.group === "Common"
        ? common.indexOf(a.value) - common.indexOf(b.value)
        : a.label.localeCompare(b.label);
    });
}

/** Hubitat's setters name their readback attribute after the command itself:
 *  setLevel -> level, setPosition -> position, setThermostatMode ->
 *  thermostatMode. Used both to cycle the right attribute and to find the enum
 *  values behind an ENUM argument. */
export function attributeForCommand(command: string): string {
  if (!command.startsWith("set") || command.length <= 3) return command;
  return command[3].toLowerCase() + command.slice(4);
}

/** Next value above `current`, wrapping to the first. A reading close to a
 *  listed value counts as that value. Used by tapBehavior "cycle". */
export function nextCycleValue(values: number[], current: number | undefined): number {
  if (values.length === 0) return current ?? 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (current === undefined) return sorted[0];
  const nearest = sorted.reduce((a, b) => (Math.abs(b - current) < Math.abs(a - current) ? b : a));
  // Colour temperature bulbs round to whole mireds (about 42 K at 6500 K) and dimmers are off by one.
  const snapped = Math.abs(nearest - current) <= Math.max(1, nearest * 0.01) ? nearest : current;
  return sorted.find((v) => v > snapped) ?? sorted[0];
}
