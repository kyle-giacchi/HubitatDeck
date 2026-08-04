import { expect, it } from "vitest";
import { commandArg, commandsFor, nextCycleValue, toggleCommand } from "../../src/actions/base";
import type { Device } from "../../src/hubitat/types";

function device(capabilities: string[], commands: string[], attributes: Device["attributes"] = {}): Device {
  return { id: "1", name: "D", label: "L", capabilities, commands, attributes };
}

it("offers only commands the device both reports and we understand", () => {
  const dimmer = device(["Switch", "SwitchLevel"], ["on", "off", "setLevel", "refresh", "configure"]);
  expect(commandsFor(dimmer)).toEqual(["on", "off", "toggle", "setLevel"]);
});

it("offers colour commands only for colour devices", () => {
  const bulb = device(["Switch", "ColorControl"], ["on", "off", "setHue", "setSaturation", "setColor"]);
  expect(commandsFor(bulb)).toContain("setHue");

  const plainSwitch = device(["Switch"], ["on", "off"]);
  expect(commandsFor(plainSwitch)).not.toContain("setHue");
});

it("offers lock commands for locks", () => {
  expect(commandsFor(device(["Lock"], ["lock", "unlock"]))).toEqual(["lock", "unlock", "toggle"]);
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
