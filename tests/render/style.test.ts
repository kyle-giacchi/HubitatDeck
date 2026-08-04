import { expect, it } from "vitest";
import { accentFor, ACCENT, ATTRIBUTE_STYLES, gaugeFor, labelFor, unitFor } from "../../src/render/style";

it("carries the units that used to live in icon.ts", () => {
  expect(unitFor("temperature")).toBe("°");
  expect(unitFor("humidity")).toBe("%");
  expect(unitFor("battery")).toBe("%");
  expect(unitFor("level")).toBe("%");
  expect(unitFor("illuminance")).toBe("lx");
  expect(unitFor("power")).toBe("W");
  expect(unitFor("energy")).toBe("kWh");
  expect(unitFor("voltage")).toBe("V");
  // An attribute the table has never heard of takes no unit rather than throwing.
  expect(unitFor("pressure")).toBe("");
});

it("titles the binary sensor states the hub reports in lower case", () => {
  expect(labelFor("contact", "open")).toBe("Open");
  expect(labelFor("contact", "closed")).toBe("Closed");
  expect(labelFor("motion", "active")).toBe("Motion");
  expect(labelFor("motion", "inactive")).toBe("Clear");
  expect(labelFor("water", "wet")).toBe("Wet");
  expect(labelFor("water", "dry")).toBe("Dry");
  expect(labelFor("presence", "present")).toBe("Home");
  expect(labelFor("presence", "not present")).toBe("Away");
  expect(labelFor("lock", "locked")).toBe("Locked");
  expect(labelFor("lock", "unlocked")).toBe("Unlocked");
  // A value outside the table is not ours to rewrite.
  expect(labelFor("contact", "jammed")).toBeUndefined();
  expect(labelFor("pressure", "1013")).toBeUndefined();
});

it("colours a battery by how alarming it is", () => {
  expect(accentFor("battery", 90)).toBe(ACCENT.on);
  expect(accentFor("battery", 50)).toBe(ACCENT.on);
  expect(accentFor("battery", 49)).toBe(ACCENT.warn);
  expect(accentFor("battery", 20)).toBe(ACCENT.warn);
  expect(accentFor("battery", 19)).toBe(ACCENT.error);
  // Declared but never reported. Number(null) is 0, which would ring red.
  expect(accentFor("battery", null)).toBeUndefined();
  expect(accentFor("battery", undefined)).toBeUndefined();
});

it("colours a binary sensor by its state, alerting only on the notable one", () => {
  expect(accentFor("contact", "open")).toBe(ACCENT.warn);
  expect(accentFor("contact", "closed")).toBe(ACCENT.on);
  expect(accentFor("motion", "active")).toBe(ACCENT.warn);
  expect(accentFor("motion", "inactive")).toBeUndefined();
  expect(accentFor("water", "wet")).toBe(ACCENT.info);
  expect(accentFor("water", "dry")).toBeUndefined();
  expect(accentFor("presence", "present")).toBe(ACCENT.on);
  expect(accentFor("presence", "not present")).toBe(ACCENT.off);
});

it("spends red only on faults: every other resting state is green or grey", () => {
  // The whole point of the palette. A device the user simply switched off must
  // never look like a device that is broken.
  for (const [attribute, value] of [
    ["switch", "off"],
    ["lock", "locked"],
    ["windowShade", "closed"],
    ["presence", "not present"],
    ["thermostatOperatingState", "heating"],
    ["contact", "open"],
    ["motion", "active"],
  ] as const) {
    expect(accentFor(attribute, value), `${attribute}=${value}`).not.toBe(ACCENT.error);
  }
  // ...and the faults that do earn it.
  expect(accentFor("battery", 5)).toBe(ACCENT.error);
});

it("gauges the bounded percentages and leaves unbounded readings alone", () => {
  expect(gaugeFor("battery", 40)).toBe(40);
  expect(gaugeFor("humidity", 100)).toBe(100);
  expect(gaugeFor("level", 0)).toBe(0);
  // Out of range clamps rather than drawing an arc past full circle.
  expect(gaugeFor("battery", 140)).toBe(100);
  expect(gaugeFor("battery", -5)).toBe(0);
  // No bounds we could defend, so no arc.
  expect(gaugeFor("power", 1200)).toBeUndefined();
  expect(gaugeFor("pressure", 1013)).toBeUndefined();
  expect(gaugeFor("battery", undefined)).toBeUndefined();
});

it("gauges illuminance logarithmically, because indoor readings pin a linear arc at zero", () => {
  // 1 lx is the floor, 10000 lx the ceiling; 100 lx — a lit room — must land
  // near the middle rather than at 1%.
  expect(gaugeFor("illuminance", 1)).toBe(0);
  expect(gaugeFor("illuminance", 10000)).toBe(100);
  expect(gaugeFor("illuminance", 100)).toBe(50);
  // Below the floor is dark, not negative.
  expect(gaugeFor("illuminance", 0)).toBe(0);
});

it("gives temperature a unit and nothing else", () => {
  // A ramp or an arc would have to know Celsius from Fahrenheit, and the hub
  // does not reliably say. Every other accent and gauge here is unit-free.
  expect(unitFor("temperature")).toBe("°");
  expect(ATTRIBUTE_STYLES.temperature.accent).toBeUndefined();
  expect(ATTRIBUTE_STYLES.temperature.gauge).toBeUndefined();
});
