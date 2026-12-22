import { expect, it } from "vitest";
import {
  commandArg,
  commandLabel,
  commandOptions,
  commandsFor,
  defaultPressCommand,
  nextCycleValue,
  toggleCommand,
} from "../../src/actions/base";
import type { Device, DeviceDetails } from "../../src/hubitat/types";

function device(capabilities: string[], commands: string[], attributes: Device["attributes"] = {}): Device {
  return { id: "1", name: "D", label: "L", room: "", capabilities, commands, attributes };
}

it("offers every command the device reports, plus the synthetic toggle", () => {
  const dimmer = device(["Switch", "SwitchLevel"], ["on", "off", "setLevel", "refresh", "configure"]);
  expect(commandsFor(dimmer)).toEqual(["toggle", "on", "off", "setLevel", "refresh", "configure"]);
});

it("does not offer toggle to a device that is neither switch nor lock", () => {
  const sensor = device(["TemperatureMeasurement"], ["refresh"]);
  expect(commandsFor(sensor)).toEqual(["refresh"]);
});

it("offers colour commands only for colour devices", () => {
  const bulb = device(["Switch", "ColorControl"], ["on", "off", "setHue", "setSaturation", "setColor"]);
  expect(commandsFor(bulb)).toContain("setHue");

  const plainSwitch = device(["Switch"], ["on", "off"]);
  expect(commandsFor(plainSwitch)).not.toContain("setHue");
});

it("offers lock commands for locks", () => {
  expect(commandsFor(device(["Lock"], ["lock", "unlock"]))).toEqual(["toggle", "lock", "unlock"]);
});

it("returns no commands for a read-only sensor", () => {
  expect(commandsFor(device(["TemperatureMeasurement"], []))).toEqual([]);
});

it("picks the opposite of the current switch or lock state", () => {
  expect(toggleCommand(device(["Switch"], ["on", "off"], { switch: "on" }))).toBe("off");
  expect(toggleCommand(device(["Switch"], ["on", "off"], { switch: "off" }))).toBe("on");
  expect(toggleCommand(device(["Lock"], ["lock", "unlock"], { lock: "locked" }))).toBe("unlock");
  // Unknown state: default to turning it on rather than doing nothing.
  expect(toggleCommand(device(["Switch"], ["on", "off"], {}))).toBe("on");
  expect(toggleCommand(device(["TemperatureMeasurement"], []))).toBeUndefined();
});

it("cycles forward through the configured values and wraps", () => {
  expect(nextCycleValue([25, 50, 100], 25)).toBe(50);
  expect(nextCycleValue([25, 50, 100], 100)).toBe(25);
  // Not exactly on a step: advance to the next one above.
  expect(nextCycleValue([25, 50, 100], 30)).toBe(50);
  expect(nextCycleValue([25, 50, 100], undefined)).toBe(25);
  expect(nextCycleValue([], 10)).toBe(10);
});

it("treats a reading close to a listed value as that value", () => {
  expect(nextCycleValue([2700, 6500], 6493)).toBe(2700);
  expect(nextCycleValue([25, 50, 100], 49)).toBe(100);
  // Nearest wins, so adjacent values still step.
  expect(nextCycleValue([50, 51], 50)).toBe(51);
  // Well between values: still the next one up.
  expect(nextCycleValue([2700, 4000, 6500], 3500)).toBe(4000);
});

// Edge cases for nextCycleValue
it("handles current value above all configured values", () => {
  expect(nextCycleValue([25, 50, 100], 150)).toBe(25);
});

it("handles duplicate values in the list", () => {
  expect(nextCycleValue([25, 25, 50, 100], 25)).toBe(50);
});

it("handles unsorted input list", () => {
  expect(nextCycleValue([100, 25, 50], 25)).toBe(50);
  expect(nextCycleValue([100, 25, 50], 100)).toBe(25);
});

it("handles single-element list", () => {
  expect(nextCycleValue([50], 50)).toBe(50);
  expect(nextCycleValue([50], 25)).toBe(50);
  expect(nextCycleValue([50], 75)).toBe(50);
});

// Edge cases for toggleCommand
it("handles device that is neither Switch nor Lock", () => {
  expect(toggleCommand(device(["TemperatureMeasurement"], ["refresh"]))).toBeUndefined();
  expect(toggleCommand(device(["Thermostat"], []))).toBeUndefined();
});

it("handles Switch device with missing switch attribute", () => {
  expect(toggleCommand(device(["Switch"], ["on", "off"], {}))).toBe("on");
});

it("falls back to push for a pure button device (no Switch, no Lock)", () => {
  // A Sonoff-style button controller: default tapBehavior is "toggle", and
  // without this fallback a fresh key just alerts on every press.
  const button = device(["Battery", "PushableButton"], ["configure", "push", "hold"]);
  expect(toggleCommand(button)).toBe("push");
});

it("does not fall back to push when the device doesn't actually report it", () => {
  expect(toggleCommand(device(["PushableButton"], ["configure"]))).toBeUndefined();
});

// --- defaultPressCommand: what "On Press" preselects on a fresh key. ---

it("defaults a Switch/Lock device to the synthetic toggle entry", () => {
  expect(defaultPressCommand(device(["Switch"], ["on", "off"], { switch: "on" }))).toBe("toggle");
  expect(defaultPressCommand(device(["Lock"], ["lock", "unlock"], { lock: "locked" }))).toBe("toggle");
});

it("defaults a pure button straight to push, skipping the misleading toggle label", () => {
  const button = device(["Battery", "PushableButton"], ["configure", "push", "hold"]);
  expect(defaultPressCommand(button)).toBe("push");
});

it("defaults to nothing when the device has no toggle-able state at all", () => {
  expect(defaultPressCommand(device(["TemperatureMeasurement"], []))).toBeUndefined();
  expect(defaultPressCommand(device(["PushableButton"], ["configure"]))).toBeUndefined();
});

// --- commandArg: what the Value field means, and what clamp() enforces. ---

it("reports no argument for the commands that take none", () => {
  for (const command of ["on", "off", "toggle", "lock", "unlock", "open", "close"]) {
    expect(commandArg(command)).toBeUndefined();
  }
  expect(commandArg(undefined)).toBeUndefined();
  expect(commandArg("refresh")).toBeUndefined();
});

it("reports Hubitat's percentage scale for hue and saturation, not 0-360 / 0-1", () => {
  expect(commandArg("setHue")).toEqual({ min: 0, max: 100 });
  expect(commandArg("setSaturation")).toEqual({ min: 0, max: 100 });
  expect(commandArg("setColorTemperature")).toEqual({ min: 2000, max: 6500 });
});

it("leaves unit-dependent setpoints unranged, since 68 is a room or a sauna", () => {
  const arg = commandArg("setHeatingSetpoint");
  expect(arg && "min" in arg).toBe(false);
});

it("offers an argument for every command the property inspector can list", () => {
  // A command in the dropdown with no table entry silently loses its Value box.
  const everything = commandsFor(
    device(
      ["Switch", "SwitchLevel", "ColorControl", "ColorTemperature", "WindowShade"],
      ["on", "off", "setLevel", "setHue", "setSaturation", "setColor", "setColorTemperature", "open", "close", "setPosition"],
    ),
  );
  const valued = everything.filter((c) => commandArg(c) !== undefined);
  expect(valued.sort()).toEqual(
    ["setColor", "setColorTemperature", "setHue", "setLevel", "setPosition", "setSaturation"].sort(),
  );
});

// --- Grouping: nothing is hidden, it is only sorted by how likely it is wanted. ---

it("groups commands as Common, More, then Advanced Options", () => {
  const dimmer = device(
    ["Switch", "SwitchLevel"],
    ["on", "off", "setLevel", "startLevelChange", "refresh", "configure"],
  );
  expect(commandOptions(dimmer)).toEqual([
    // Common keeps CAPABILITY_COMMANDS' order (Switch declares on, off, toggle),
    // not the order commandsFor happens to emit them in.
    { value: "on", label: "On", group: "Common" },
    { value: "off", label: "Off", group: "Common" },
    { value: "toggle", label: "Toggle", group: "Common" },
    { value: "setLevel", label: "Set Brightness", group: "Common" },
    { value: "startLevelChange", label: "Start Level Change", group: "More" },
    { value: "configure", label: "Configure", group: "Advanced Options" },
    { value: "refresh", label: "Refresh", group: "Advanced Options" },
  ]);
});

it("de-camelCases a command no label table anticipated", () => {
  expect(commandLabel("setColorTemperature")).toBe("Set Color Temperature");
  expect(commandLabel("startLevelChange")).toBe("Start Level Change");
  expect(commandLabel("push")).toBe("Push Button");
  // A driver-invented command still has to read as something.
  expect(commandLabel("beepTwice2")).toBe("Beep Twice2");
});

it("puts a command outside the device's capabilities in More, not Common", () => {
  // setLevel is Common only for a SwitchLevel device.
  const plain = device(["Switch"], ["on", "off", "setLevel"]);
  const setLevel = commandOptions(plain).find((o) => o.value === "setLevel");
  expect(setLevel?.group).toBe("More");
});

it("sorts More and Advanced Options alphabetically", () => {
  const odd = device(["Switch"], ["on", "off", "zeta", "alpha", "poll", "configure"]);
  const groups = (name: string) =>
    commandOptions(odd)
      .filter((o) => o.group === name)
      .map((o) => o.value);
  expect(groups("More")).toEqual(["alpha", "zeta"]);
  expect(groups("Advanced Options")).toEqual(["configure", "poll"]);
});

// --- commandArg with hub-discovered details. ---

const THERMOSTAT_DETAILS: DeviceDetails = {
  commands: [
    { command: "setThermostatMode", args: [{ name: "Mode", type: "ENUM", required: true }] },
    { command: "setFanSpeed", args: [{ name: "Speed", type: "ENUM", required: true }] },
    { command: "speak", args: [{ name: "Text", type: "STRING", required: true }] },
    { command: "refresh", args: [] },
  ],
  enums: { thermostatMode: ["heat", "cool", "off"] },
};

it("prefers our curated range over anything the hub declares", () => {
  const details: DeviceDetails = {
    commands: [{ command: "setLevel", args: [{ name: "Level", type: "NUMBER", required: true }] }],
    enums: {},
  };
  expect(commandArg("setLevel", details)).toEqual({ min: 0, max: 100 });
});

it("turns a hub-declared ENUM into a value list when an attribute mirrors it", () => {
  expect(commandArg("setThermostatMode", THERMOSTAT_DETAILS)).toEqual({
    values: ["heat", "cool", "off"],
  });
});

it("falls back to a text box for an ENUM no attribute mirrors", () => {
  expect(commandArg("setFanSpeed", THERMOSTAT_DETAILS)).toEqual({ placeholder: "Speed" });
});

it("offers a text box for a declared string argument", () => {
  expect(commandArg("speak", THERMOSTAT_DETAILS)).toEqual({ placeholder: "Text" });
});

it("offers no value box for a command that declares no arguments", () => {
  expect(commandArg("refresh", THERMOSTAT_DETAILS)).toBeUndefined();
});

it("offers no value box for a command the details do not mention", () => {
  expect(commandArg("toggle", THERMOSTAT_DETAILS)).toBeUndefined();
});

it("behaves exactly as before when there are no details", () => {
  expect(commandArg("setLevel")).toEqual({ min: 0, max: 100 });
  expect(commandArg("setThermostatMode")).toBeUndefined();
  expect(commandArg(undefined)).toBeUndefined();
});
