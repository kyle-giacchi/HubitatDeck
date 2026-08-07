import { expect, it } from "vitest";
import { GLYPH_NAMES, GLYPH_OPTIONS, GLYPHS, glyphFor, primaryAttributeFor } from "../../src/render/glyph";
import type { Device } from "../../src/hubitat/types";

function device(capabilities: string[]): Device {
  return { id: "1", name: "Driver", label: "Thing", room: "", capabilities, commands: [], attributes: {} };
}

it("picks the most specific glyph when a device declares several capabilities", () => {
  // The two orderings that matter. A dimmer bulb reports Switch as well as
  // SwitchLevel and must not draw a plug; a battery deadbolt reports Battery as
  // well as Lock and must not draw a battery.
  expect(glyphFor(device(["Switch", "SwitchLevel"]))).toBe(GLYPHS.bulbOff);
  expect(glyphFor(device(["Lock", "Battery"]))).toBe(GLYPHS.lockLocked);
  expect(glyphFor(device(["Switch", "ColorControl"]))).toBe(GLYPHS.bulbOff);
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
  expect(glyphFor(device(["ContactSensor"]))).toBe(GLYPHS.contactClosed);
  expect(glyphFor(device(["MotionSensor"]))).toBe(GLYPHS.motionStill);
  expect(glyphFor(device(["WaterSensor"]))).toBe(GLYPHS.waterDry);
  expect(glyphFor(device(["PresenceSensor"]))).toBe(GLYPHS.presenceAway);
  expect(glyphFor(device(["Thermostat"]))).toBe(GLYPHS.thermostatIdle);
  expect(glyphFor(device(["FanControl"]))).toBe(GLYPHS.fanOff);
  // A real fan controller drives speed through SwitchLevel and reports Switch
  // as well; neither may take the bulb.
  expect(glyphFor(device(["Switch", "SwitchLevel", "FanControl"]))).toBe(GLYPHS.fanOff);
  expect(primaryAttributeFor(device(["Switch", "SwitchLevel", "FanControl"]))).toBe("switch");
  expect(glyphFor(device(["WindowShade"]))).toBe(GLYPHS.shadeOpen);
  expect(glyphFor(device(["WindowBlind", "WindowShade"]))).toBe(GLYPHS.blindOpen);
  // Shade drivers drive position through SwitchLevel; that must not win.
  expect(glyphFor(device(["WindowShade", "SwitchLevel", "Switch"]))).toBe(GLYPHS.shadeOpen);
  expect(glyphFor(device(["Battery"]))).toBe(GLYPHS.batteryMid);
  // A presence sensor that also reports MotionSensor must still draw presence.
  expect(glyphFor(device(["MotionSensor", "PresenceSensor"]))).toBe(GLYPHS.presenceAway);
  expect(glyphFor(device(["SmokeDetector"]))).toBe(GLYPHS.smokeClear);
  expect(glyphFor(device(["CarbonMonoxideDetector"]))).toBe(GLYPHS.carbonMonoxideClear);
  expect(glyphFor(device(["SoundSensor"]))).toBe(GLYPHS.soundQuiet);
  expect(glyphFor(device(["Valve"]))).toBe(GLYPHS.valveClosed);
  expect(glyphFor(device(["GarageDoorControl"]))).toBe(GLYPHS.garageDoorClosed);
  // An interior door is its own glyph, not the garage's.
  expect(glyphFor(device(["DoorControl"]))).toBe(GLYPHS.doorClosed);
});

it("seats AccelerationSensor, ShockSensor, and TamperAlert below the primary sensor types", () => {
  // A multipurpose sensor reports Contact plus Acceleration and Tamper as
  // secondary flags — the reading it was bought for must not lose its icon.
  expect(glyphFor(device(["ContactSensor", "AccelerationSensor", "TamperAlert"]))).toBe(GLYPHS.contactClosed);
  expect(glyphFor(device(["MotionSensor", "ShockSensor"]))).toBe(GLYPHS.motionStill);
  // A device with only the secondary capability still gets its own glyph.
  expect(glyphFor(device(["AccelerationSensor"]))).toBe(GLYPHS.accelerationStill);
  expect(glyphFor(device(["ShockSensor"]))).toBe(GLYPHS.shockStill);
  expect(glyphFor(device(["TamperAlert"]))).toBe(GLYPHS.tamperSecure);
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
  expect(glyphFor(sensing(["MotionSensor"], { motion: "inactive" }))).toBe(GLYPHS.motionStill);
  expect(glyphFor(sensing(["PresenceSensor"], { presence: "present" }))).toBe(GLYPHS.presenceHome);
  expect(glyphFor(sensing(["PresenceSensor"], { presence: "not present" }))).toBe(GLYPHS.presenceAway);
  expect(glyphFor(sensing(["Switch"], { switch: "on" }))).toBe(GLYPHS.switchOn);
  expect(glyphFor(sensing(["Switch"], { switch: "off" }))).toBe(GLYPHS.switchOff);
  expect(glyphFor(sensing(["SwitchLevel"], { switch: "on" }))).toBe(GLYPHS.bulbOn);
  expect(glyphFor(sensing(["Lock"], { lock: "unlocked" }))).toBe(GLYPHS.lockOpen);
  expect(glyphFor(sensing(["Lock"], { lock: "locked" }))).toBe(GLYPHS.lockLocked);
  expect(glyphFor(sensing(["ContactSensor"], { contact: "open" }))).toBe(GLYPHS.contactOpen);
  expect(glyphFor(sensing(["WaterSensor"], { water: "wet" }))).toBe(GLYPHS.waterWet);
  expect(glyphFor(sensing(["FanControl"], { switch: "on" }))).toBe(GLYPHS.fanOn);
  expect(glyphFor(sensing(["SmokeDetector"], { smoke: "detected" }))).toBe(GLYPHS.smokeDetected);
  expect(glyphFor(sensing(["SmokeDetector"], { smoke: "clear" }))).toBe(GLYPHS.smokeClear);
  expect(glyphFor(sensing(["CarbonMonoxideDetector"], { carbonMonoxide: "detected" }))).toBe(
    GLYPHS.carbonMonoxideDetected,
  );
  expect(glyphFor(sensing(["SoundSensor"], { sound: "detected" }))).toBe(GLYPHS.soundDetected);
  expect(glyphFor(sensing(["Valve"], { valve: "open" }))).toBe(GLYPHS.valveOpen);
  expect(glyphFor(sensing(["Valve"], { valve: "closed" }))).toBe(GLYPHS.valveClosed);
  expect(glyphFor(sensing(["GarageDoorControl"], { door: "open" }))).toBe(GLYPHS.garageDoorOpen);
  // Transient door states are neither: they keep the resting form.
  expect(glyphFor(sensing(["GarageDoorControl"], { door: "opening" }))).toBe(GLYPHS.garageDoorClosed);
  // Same `door` attribute, its own pair of glyphs.
  expect(glyphFor(sensing(["DoorControl"], { door: "open" }))).toBe(GLYPHS.doorOpen);
  expect(glyphFor(sensing(["DoorControl"], { door: "closed" }))).toBe(GLYPHS.doorClosed);
  expect(glyphFor(sensing(["AccelerationSensor"], { acceleration: "active" }))).toBe(GLYPHS.accelerationActive);
  expect(glyphFor(sensing(["ShockSensor"], { shock: "detected" }))).toBe(GLYPHS.shockActive);
  expect(glyphFor(sensing(["TamperAlert"], { tamper: "detected" }))).toBe(GLYPHS.tamperDetected);
});

it("reads a battery's percentage into near-empty, half, mid, and full glyphs", () => {
  const b = (pct: string) => glyphFor(sensing(["Battery"], { battery: pct }));
  expect(b("5")).toBe(GLYPHS.batteryLow);
  // These are the Threshold Ladder's stages now, not a bucket function of their
  // own: 20 is where the ring turns amber and 50 where it turns yellow, so the
  // shape and the colour cannot change at different readings.
  expect(b("20")).toBe(GLYPHS.batteryLow);
  expect(b("21")).toBe(GLYPHS.batteryHalf);
  expect(b("50")).toBe(GLYPHS.batteryHalf);
  expect(b("51")).toBe(GLYPHS.batteryMid);
  expect(b("89")).toBe(GLYPHS.batteryMid);
  expect(b("90")).toBe(GLYPHS.batteryFull);
  expect(b("100")).toBe(GLYPHS.batteryFull);
  // No reading at all keeps the resting mid glyph, not a crash.
  expect(glyphFor(device(["Battery"]))).toBe(GLYPHS.batteryMid);
});

it("gives a shade and a blind three states, not two", () => {
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "open" }))).toBe(GLYPHS.shadeOpen);
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "partially open" }))).toBe(GLYPHS.shadeMid);
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "closed" }))).toBe(GLYPHS.shadeClosed);
  // A blind reads the same vocabulary under its own glyph.
  const blind = ["WindowBlind", "WindowShade"];
  expect(glyphFor(sensing(blind, { windowShade: "closed" }))).toBe(GLYPHS.blindClosed);
  expect(glyphFor(sensing(blind, { windowShade: "partially open" }))).toBe(GLYPHS.blindMid);
  // Mid-travel is neither: it keeps the resting form rather than drawing nothing.
  expect(glyphFor(sensing(["WindowShade"], { windowShade: "closing" }))).toBe(GLYPHS.shadeOpen);
});

it("reads the operating state for a thermostat, pending states included", () => {
  const t = (state: string) => glyphFor(sensing(["Thermostat"], { thermostatOperatingState: state }));
  expect(t("idle")).toBe(GLYPHS.thermostatIdle);
  expect(t("heating")).toBe(GLYPHS.thermostatHeat);
  expect(t("pending heat")).toBe(GLYPHS.thermostatHeat);
  expect(t("cooling")).toBe(GLYPHS.thermostatCool);
  expect(t("pending cool")).toBe(GLYPHS.thermostatCool);
  expect(glyphFor(device(["Thermostat"]))).toBe(GLYPHS.thermostatIdle);
});

it("only ever swaps a glyph for its own device's attribute", () => {
  // A thermostat that reports presence must not turn into a house, and a lock
  // that reports `switch` must not turn into a switch glyph.
  expect(glyphFor(sensing(["Thermostat"], { presence: "present" }))).toBe(GLYPHS.thermostatIdle);
  expect(glyphFor(sensing(["Lock"], { switch: "on", lock: "locked" }))).toBe(GLYPHS.lockLocked);
  expect(glyphFor(sensing(["WaterSensor"], { motion: "active" }))).toBe(GLYPHS.waterDry);
});

it("draws no glyph for a meter, even one with a battery to fall through to", () => {
  // The meters sit above Battery precisely so this stops here. A thermometer
  // with a coin cell is a thermometer; a battery gauge on it would be reporting
  // the least interesting thing the device knows.
  expect(glyphFor(device(["TemperatureMeasurement", "Battery"]))).toBeUndefined();
  expect(glyphFor(device(["PowerMeter", "EnergyMeter", "Battery"]))).toBeUndefined();
  expect(glyphFor(device(["IlluminanceMeasurement"]))).toBeUndefined();
  // But a real device type above them still wins, so a motion sensor that also
  // reports lux and temperature keeps its own icon.
  expect(glyphFor(device(["MotionSensor", "IlluminanceMeasurement", "TemperatureMeasurement"]))).toBe(
    GLYPHS.motionStill,
  );
});

it("names the attribute each device is about", () => {
  expect(primaryAttributeFor(device(["SwitchLevel", "Switch"]))).toBe("level");
  expect(primaryAttributeFor(device(["Switch"]))).toBe("switch");
  expect(primaryAttributeFor(device(["Lock", "Battery"]))).toBe("lock");
  // A shade's number, not its vocabulary: "60%" says more than "Part Open".
  expect(primaryAttributeFor(device(["WindowShade", "SwitchLevel"]))).toBe("position");
  // A thermostat is for its temperature; the operating state only drives the glyph.
  expect(primaryAttributeFor(device(["Thermostat"]))).toBe("temperature");
  expect(primaryAttributeFor(device(["TemperatureMeasurement", "Battery"]))).toBe("temperature");
  expect(primaryAttributeFor(device(["Battery"]))).toBe("battery");
  expect(primaryAttributeFor(device(["ContactSensor", "TamperAlert"]))).toBe("contact");
});

it("has no primary attribute for a device with no reading to rest on", () => {
  // `pushed` is an event, not a state — a button key has nothing to display.
  expect(primaryAttributeFor(device(["Battery", "PushableButton"]))).toBeUndefined();
  expect(primaryAttributeFor(device([]))).toBeUndefined();
  expect(primaryAttributeFor(device(["PressureMeasurement"]))).toBeUndefined();
});

it("resolves the glyph and the primary attribute from the same matched row", () => {
  // The reason the two live in one table: a device where they disagreed about
  // which capability won would print one device's reading under another's icon.
  const blind = device(["WindowBlind", "WindowShade", "SwitchLevel", "Switch", "Battery"]);
  expect(glyphFor(blind)).toBe(GLYPHS.blindOpen);
  expect(primaryAttributeFor(blind)).toBe("position");
});

it("resolves an explicit override by name and refuses anything else", () => {
  const d = sensing(["MotionSensor"], { motion: "active", switch: "on" });
  // The override picks the family; the device's own state still picks the half.
  expect(glyphFor(d, "bulbOff")).toBe(GLYPHS.bulbOn);
  expect(glyphFor(d, "lockLocked")).toBe(GLYPHS.lockLocked);
  // An override on a device no capability row matched still draws.
  expect(glyphFor(device(["PressureMeasurement"]), "scene")).toBe(GLYPHS.scene);
  // The Threshold Ladder stays with its own family.
  expect(glyphFor(sensing(["Battery"], { battery: "5" }), "bulbOff")).toBe(GLYPHS.bulbOff);
  expect(glyphFor(sensing(["Battery"], { battery: "5" }), "batteryMid")).toBe(GLYPHS.batteryLow);
  // A hand-edited settings file must not get arbitrary text into the markup.
  expect(glyphFor(d, '"/><script>')).toBe(GLYPHS.motionActive);
  expect(glyphFor(d, "")).toBe(GLYPHS.motionActive);
});

it("offers one option per family, never a state variant", () => {
  expect(GLYPH_NAMES).toEqual(Object.keys(GLYPHS));
  // Nothing in the list can be missing its path, or the panel offers an option
  // that draws an empty key.
  for (const name of GLYPH_NAMES) expect(GLYPHS[name].length).toBeGreaterThan(0);
  // Every offered value is a real glyph, and no two families share one.
  const values = GLYPH_OPTIONS.map((o) => o.value);
  expect(new Set(values).size).toBe(values.length);
  for (const v of values) expect(GLYPHS[v]).toBeDefined();
  // A variant of an offered family is never offered itself.
  expect(values).not.toContain("bulbOn");
  expect(values).not.toContain("batteryLow");
  expect(values).not.toContain("speakerOn");
  // Offered but unreachable from any capability: no BY_CAPABILITY row draws a
  // speaker, so the picker is the only way in — and it still has to swap state.
  expect(glyphFor(sensing(["AudioVolume"], { switch: "on" }), "speakerOff")).toBe(GLYPHS.speakerOn);
  expect(glyphFor(sensing(["AudioVolume"], { switch: "off" }), "speakerOff")).toBe(GLYPHS.speakerOff);
  for (const o of GLYPH_OPTIONS) expect(o.label).toBeTruthy();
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
