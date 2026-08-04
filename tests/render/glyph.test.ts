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
  // A plain switch really is a plug.
  expect(glyphFor(device(["Switch"]))).toBe(GLYPHS.plug);
});

it("falls back to a generic sensor rather than drawing nothing", () => {
  expect(glyphFor(device([]))).toBe(GLYPHS.sensor);
  expect(glyphFor(device(["PressureMeasurement"]))).toBe(GLYPHS.sensor);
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
});

it("swaps motion and presence for their active form, and only for their own device", () => {
  const sensing = (capabilities: string[], attributes: Device["attributes"]): Device => ({
    ...device(capabilities),
    attributes,
  });

  expect(glyphFor(sensing(["MotionSensor"], { motion: "active" }))).toBe(GLYPHS.motionActive);
  expect(glyphFor(sensing(["MotionSensor"], { motion: "inactive" }))).toBe(GLYPHS.motion);
  expect(glyphFor(sensing(["PresenceSensor"], { presence: "present" }))).toBe(GLYPHS.presenceHome);
  expect(glyphFor(sensing(["PresenceSensor"], { presence: "not present" }))).toBe(GLYPHS.presence);
  // A device that merely reports the attribute keeps its own glyph.
  expect(glyphFor(sensing(["Thermostat"], { presence: "present" }))).toBe(GLYPHS.thermostat);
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
