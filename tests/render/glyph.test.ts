import { expect, it } from "vitest";
import { GLYPH_NAMES, GLYPHS, glyphByName, glyphFor } from "../../src/render/glyph";
import type { Device } from "../../src/hubitat/types";

function device(capabilities: string[]): Device {
  return { id: "1", name: "Driver", label: "Thing", capabilities, commands: [], attributes: {} };
}

it("picks the most specific glyph when a device declares several capabilities", () => {
  // The two orderings that matter. A dimmer bulb reports Switch as well as
  // SwitchLevel and must not draw a plug; a battery deadbolt reports Battery as
  // well as Lock and must not draw a battery.
  expect(glyphFor(device(["Switch", "SwitchLevel"]))).toBe(GLYPHS.bulb);
  expect(glyphFor(device(["Lock", "Battery"]))).toBe(GLYPHS.lock);
  expect(glyphFor(device(["Switch", "ColorControl"]))).toBe(GLYPHS.bulb);
  // A plain switch has no shape of its own, so it spells out its state.
  expect(glyphFor(device(["Switch"]))).toBe(GLYPHS.switchOff);
});

it("draws nothing for a device that only relays a number", () => {
  // The reading is the icon on these keys. A generic circle behind it added no
  // information and shrank the number to make room for itself.
  expect(glyphFor(device([]))).toBeUndefined();
  expect(glyphFor(device(["PressureMeasurement"]))).toBeUndefined();
  expect(glyphFor(device(["TemperatureMeasurement"]))).toBeUndefined();
});

it("maps each sensor capability to its own glyph", () => {
  expect(glyphFor(device(["ContactSensor"]))).toBe(GLYPHS.contact);
  expect(glyphFor(device(["MotionSensor"]))).toBe(GLYPHS.motion);
  expect(glyphFor(device(["WaterSensor"]))).toBe(GLYPHS.water);
  expect(glyphFor(device(["PresenceSensor"]))).toBe(GLYPHS.presence);
  expect(glyphFor(device(["Thermostat"]))).toBe(GLYPHS.thermostat);
  expect(glyphFor(device(["FanControl"]))).toBe(GLYPHS.fan);
  expect(glyphFor(device(["WindowShade"]))).toBe(GLYPHS.shade);
  expect(glyphFor(device(["WindowBlind", "WindowShade"]))).toBe(GLYPHS.blind);
  // Shade drivers drive position through SwitchLevel; that must not win.
  expect(glyphFor(device(["WindowShade", "SwitchLevel", "Switch"]))).toBe(GLYPHS.shade);
  expect(glyphFor(device(["Battery"]))).toBe(GLYPHS.battery);
  // A presence sensor that also reports MotionSensor must still draw presence.
  expect(glyphFor(device(["MotionSensor", "PresenceSensor"]))).toBe(GLYPHS.presence);
  expect(glyphFor(device(["SmokeDetector"]))).toBe(GLYPHS.smoke);
  expect(glyphFor(device(["CarbonMonoxideDetector"]))).toBe(GLYPHS.carbonMonoxide);
  expect(glyphFor(device(["SoundSensor"]))).toBe(GLYPHS.sound);
  expect(glyphFor(device(["Valve"]))).toBe(GLYPHS.valve);
  expect(glyphFor(device(["GarageDoorControl"]))).toBe(GLYPHS.garageDoor);
  expect(glyphFor(device(["DoorControl"]))).toBe(GLYPHS.garageDoor);
});

it("seats AccelerationSensor, ShockSensor, and TamperAlert below the primary sensor types", () => {
  // A multipurpose sensor reports Contact plus Acceleration and Tamper as
  // secondary flags — the reading it was bought for must not lose its icon.
  expect(glyphFor(device(["ContactSensor", "AccelerationSensor", "TamperAlert"]))).toBe(GLYPHS.contact);
  expect(glyphFor(device(["MotionSensor", "ShockSensor"]))).toBe(GLYPHS.motion);
  // A device with only the secondary capability still gets its own glyph.
  expect(glyphFor(device(["AccelerationSensor"]))).toBe(GLYPHS.acceleration);
  expect(glyphFor(device(["ShockSensor"]))).toBe(GLYPHS.shock);
  expect(glyphFor(device(["TamperAlert"]))).toBe(GLYPHS.tamper);
});

it("draws a button for a pure PushableButton device, not its Battery", () => {
  // A Sonoff-style button controller reports Battery alongside PushableButton
  // — it must not look like a battery gauge on the key.
  expect(glyphFor(device(["Battery", "HoldableButton", "PushableButton"]))).toBe(GLYPHS.button);
  // A Scene Activator reports PushableButton too, but its Switch state is
  // what's worth showing.
  expect(glyphFor(device(["Switch", "PushableButton"]))).toBe(GLYPHS.switchOff);
});

const sensing = (capabilities: string[], attributes: Device["attributes"]): Device => ({
  ...device(capabilities),
  attributes,
});

it("swaps each glyph for the form its own state is in", () => {
  expect(glyphFor(sensing(["MotionSensor"], { motion: "active" }))).toBe(GLYPHS.motionActive);
  expect(glyphFor(sensing(["MotionSensor"], { motion: "inactive" }))).toBe(GLYPHS.motion);
  expect(glyphFor(sensing(["PresenceSensor"], { presence: "present" }))).toBe(GLYPHS.presenceHome);
  expect(glyphFor(sensing(["PresenceSensor"], { presence: "not present" }))).toBe(GLYPHS.presence);
  expect(glyphFor(sensing(["Switch"], { switch: "on" }))).toBe(GLYPHS.switchOn);
  expect(glyphFor(sensing(["Switch"], { switch: "off" }))).toBe(GLYPHS.switchOff);
  expect(glyphFor(sensing(["SwitchLevel"], { switch: "on" }))).toBe(GLYPHS.bulbOn);
  expect(glyphFor(sensing(["Lock"], { lock: "unlocked" }))).toBe(GLYPHS.lockOpen);
  expect(glyphFor(sensing(["Lock"], { lock: "locked" }))).toBe(GLYPHS.lock);
  expect(glyphFor(sensing(["ContactSensor"], { contact: "open" }))).toBe(GLYPHS.contactOpen);
  expect(glyphFor(sensing(["WaterSensor"], { water: "wet" }))).toBe(GLYPHS.waterWet);
  expect(glyphFor(sensing(["FanControl"], { switch: "on" }))).toBe(GLYPHS.fanOn);
  expect(glyphFor(sensing(["SmokeDetector"], { smoke: "detected" }))).toBe(GLYPHS.smokeDetected);
  expect(glyphFor(sensing(["SmokeDetector"], { smoke: "clear" }))).toBe(GLYPHS.smoke);
  expect(glyphFor(sensing(["CarbonMonoxideDetector"], { carbonMonoxide: "detected" }))).toBe(
    GLYPHS.carbonMonoxideDetected,
  );
  expect(glyphFor(sensing(["SoundSensor"], { sound: "detected" }))).toBe(GLYPHS.soundDetected);
  expect(glyphFor(sensing(["Valve"], { valve: "open" }))).toBe(GLYPHS.valveOpen);
  expect(glyphFor(sensing(["Valve"], { valve: "closed" }))).toBe(GLYPHS.valve);
  expect(glyphFor(sensing(["GarageDoorControl"], { door: "open" }))).toBe(GLYPHS.garageDoorOpen);
  // Transient door states are neither: they keep the resting form.
  expect(glyphFor(sensing(["GarageDoorControl"], { door: "opening" }))).toBe(GLYPHS.garageDoor);
  expect(glyphFor(sensing(["AccelerationSensor"], { acceleration: "active" }))).toBe(GLYPHS.accelerationActive);
  expect(glyphFor(sensing(["ShockSensor"], { shock: "detected" }))).toBe(GLYPHS.shockActive);
  expect(glyphFor(sensing(["TamperAlert"], { tamper: "detected" }))).toBe(GLYPHS.tamperDetected);
});

it("gives a shade and a blind three states, not two", () => {
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "open" }))).toBe(GLYPHS.shade);
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "partially open" }))).toBe(GLYPHS.shadeMid);
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "closed" }))).toBe(GLYPHS.shadeClosed);
  // A blind reads the same vocabulary under its own glyph.
  const blind = ["WindowBlind", "WindowShade"];
  expect(glyphFor(sensing(blind, { windowShade: "closed" }))).toBe(GLYPHS.blindClosed);
  expect(glyphFor(sensing(blind, { windowShade: "partially open" }))).toBe(GLYPHS.blindMid);
  // Mid-travel is neither: it keeps the resting form rather than drawing nothing.
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "closing" }))).toBe(GLYPHS.shade);
});

it("reads the operating state for a thermostat, pending states included", () => {
  const t = (state: string) => glyphFor(sensing(["Thermostat"], { thermostatOperatingState: state }));
  expect(t("idle")).toBe(GLYPHS.thermostat);
  expect(t("heating")).toBe(GLYPHS.thermostatHeat);
  expect(t("pending heat")).toBe(GLYPHS.thermostatHeat);
  expect(t("cooling")).toBe(GLYPHS.thermostatCool);
  expect(t("pending cool")).toBe(GLYPHS.thermostatCool);
  expect(glyphFor(device(["Thermostat"]))).toBe(GLYPHS.thermostat);
});

it("only ever swaps a glyph for its own device's attribute", () => {
  // A thermostat that reports presence must not turn into a house, and a lock
  // that reports `switch` must not turn into a switch glyph.
  expect(glyphFor(sensing(["Thermostat"], { presence: "present" }))).toBe(GLYPHS.thermostat);
  expect(glyphFor(sensing(["Lock"], { switch: "on", lock: "locked" }))).toBe(GLYPHS.lock);
  expect(glyphFor(sensing(["WaterSensor"], { motion: "active" }))).toBe(GLYPHS.water);
});

it("resolves an explicit override by name and refuses anything else", () => {
  expect(glyphByName("bulb")).toBe(GLYPHS.bulb);
  expect(glyphByName("lock")).toBe(GLYPHS.lock);
  // A hand-edited settings file must not get arbitrary text into the markup.
  expect(glyphByName('"/><script>')).toBeUndefined();
  expect(glyphByName("")).toBeUndefined();
  expect(glyphByName(undefined)).toBeUndefined();
});

it("offers every glyph in the table to the property inspector", () => {
  expect(GLYPH_NAMES).toEqual(Object.keys(GLYPHS));
  // Nothing in the list can be missing its path, or the panel offers an option
  // that draws an empty key.
  for (const name of GLYPH_NAMES) expect(GLYPHS[name].length).toBeGreaterThan(0);
});

it("keeps every path inside the 24x24 box it is scaled from", () => {
  // Path data is ours, but a stray coordinate would silently overflow the icon
  // slot and collide with the reading below it.
  for (const [name, path] of Object.entries(GLYPHS)) {
    const numbers = path.match(/-?\d+(\.\d+)?/g) ?? [];
    for (const n of numbers) {
      expect(Math.abs(Number(n)), `${name} coordinate ${n}`).toBeLessThanOrEqual(24);
    }
  }
});
