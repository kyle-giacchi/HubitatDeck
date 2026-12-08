import type { Device } from "../../src/hubitat/types";
import { deviceIconState, keyControls } from "../../src/render/icon";
import { expect, it } from "vitest";
import { accentFor, ACCENT, ATTRIBUTE_STYLES, gaugeFor, labelFor, ladderFor, RESTING_ACCENT, setThresholdTuning, temperatureUnitFrom, thresholdFor, TUNABLE_LADDERS, unitFor } from "../../src/render/style";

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

it("prints a temperature's suffix per key, and every other unit per attribute", () => {
  expect(unitFor("temperature", "", "C")).toBe("°C");
  expect(unitFor("temperature", "deg", "C")).toBe("°");
  expect(unitFor("temperature", "C", "F")).toBe("°C");
  // Automatic states a scale only when one was declared.
  expect(unitFor("temperature", "", undefined)).toBe("°");
  // Hand-edited junk falls back to automatic rather than printing itself.
  expect(unitFor("temperature", "kelvin", "F")).toBe("°F");
  // The override belongs to temperature alone: a battery is a percentage.
  expect(unitFor("battery", "C", "C")).toBe("%");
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

it("climbs a battery's ladder a stage at a time, amber only at the bottom", () => {
  expect(accentFor("battery", 95)).toBe(RESTING_ACCENT);
  expect(accentFor("battery", 51)).toBe(RESTING_ACCENT);
  // Yellow, then amber: the softer stage is what makes the amber one mean
  // something. Both bounds are inclusive.
  expect(accentFor("battery", 50)).toBe(ACCENT.caution);
  expect(accentFor("battery", 21)).toBe(ACCENT.caution);
  expect(accentFor("battery", 20)).toBe(ACCENT.warn);
  expect(accentFor("battery", 1)).toBe(ACCENT.warn);
  // A stage that carries only a glyph leaves the colour to fall through.
  expect(accentFor("battery", 90)).toBe(RESTING_ACCENT);
  // Declared but never reported. Number(null) is 0, which would ring amber.
  expect(accentFor("battery", null)).toBeUndefined();
  expect(accentFor("battery", undefined)).toBeUndefined();
});

it("reads a ladder from the severe end, and only for a real number", () => {
  expect(thresholdFor("battery", 5)).toMatchObject({ at: 20, glyph: "batteryLow" });
  // 5 is below 50 as well; most severe first means the 20 stage answers.
  expect(thresholdFor("battery", 40)).toMatchObject({ at: 50, glyph: "batteryHalf" });
  expect(thresholdFor("battery", 100)).toMatchObject({ at: 90, glyph: "batteryFull" });
  expect(thresholdFor("battery", 70)).toBeUndefined();
  // Number("") and Number(null) are both 0 — past every "below" stage, so an
  // unreported cell would ring the worst colour the ladder has.
  for (const empty of [null, undefined, "", "unknown"]) {
    expect(thresholdFor("battery", empty), String(empty)).toBeUndefined();
  }
  // An attribute with no ladder is not an error, just no stages.
  expect(thresholdFor("humidity", 40)).toBeUndefined();
});

it("colours a binary sensor by its state, alerting only on the notable one", () => {
  // Inactive is grey, never `undefined`: an empty slot is filled by the global
  // Default Accent in `deviceIconState`, so returning nothing would ring a
  // closed window and a clear motion sensor in the on-state colour.
  expect(accentFor("contact", "open")).toBe(ACCENT.warn);
  expect(accentFor("contact", "closed")).toBe(ACCENT.off);
  expect(accentFor("motion", "active")).toBe(ACCENT.warn);
  expect(accentFor("motion", "inactive")).toBe(ACCENT.off);
  // Amber with the other thresholds, not blue: water where it should not be is
  // the whole reason the sensor is on the deck.
  expect(accentFor("water", "wet")).toBe(ACCENT.warn);
  expect(accentFor("water", "dry")).toBe(ACCENT.off);
  expect(accentFor("presence", "present")).toBe(RESTING_ACCENT);
  expect(accentFor("presence", "not present")).toBe(ACCENT.off);
});

it("gives every named state of a binary attribute a colour, over the whole table", () => {
  // The rule CONTRIBUTING.md pins: active accents, notable alerts, inactive
  // greys — and inactive is `ACCENT.off` *outright*. `undefined` there is not
  // "no ring", it is an empty slot that `deviceIconState` fills with the global
  // Default Accent, so a closed window would ring as though it were open. This
  // is table-wide rather than per-attribute so a new binary attribute cannot be
  // added with the resting half left out.
  for (const [attribute, style] of Object.entries(ATTRIBUTE_STYLES)) {
    if (!style.labels || !style.accent) continue;
    for (const value of Object.keys(style.labels)) {
      // "unknown" is the one exemption: a shade or door that cannot say where it
      // is has no state to colour, so it genuinely draws nothing.
      if (value === "unknown") continue;
      expect(accentFor(attribute, value), `${attribute}=${value}`).toBeDefined();
    }
  }
});

it("reads a lock the way it reads a contact: locked is the resting state", () => {
  // This used to be inverted — unlocked rang green — which coloured the state
  // worth noticing as the unremarkable one.
  expect(accentFor("lock", "locked")).toBe(RESTING_ACCENT);
  expect(accentFor("lock", "unlocked")).toBe(ACCENT.warn);
});

it("gives a thermostat's operating state no colour at all", () => {
  // Heating vs cooling is a mode, and colour is spent on resting vs threshold.
  // The thermostatHeat/thermostatCool glyphs carry it alone (ADR-0008).
  for (const state of ["heating", "cooling", "pending heat", "pending cool", "idle", "fan only"]) {
    expect(accentFor("thermostatOperatingState", state), state).toBeUndefined();
  }
  // The labels stay: the key still prints "Heating".
  expect(labelFor("thermostatOperatingState", "pending heat")).toBe("Heating");
});

it("never lets the resting marker reach a key as a colour", () => {
  // It is not a CSS colour, so a leak draws nothing rather than something
  // plausible. deviceIconState swaps it for the Default Accent; these are the
  // attributes that hand it over.
  expect(RESTING_ACCENT).not.toMatch(/^#/);
  const resting: Array<[string, string | number]> = [
    ["switch", "on"],
    ["lock", "locked"],
    ["presence", "present"],
    ["valve", "open"],
    ["windowShade", "open"],
    ["battery", 80],
  ];
  for (const [attribute, value] of resting) {
    expect(accentFor(attribute, value), attribute).toBe(RESTING_ACCENT);
  }
});

it("alerts the alarm sensors only once they have fired, and greys them at rest", () => {
  // The eight families that got glyphs before they got styles: without an entry
  // here a smoke detector changed shape and rang nothing.
  expect(accentFor("smoke", "detected")).toBe(ACCENT.warn);
  expect(accentFor("smoke", "tested")).toBe(ACCENT.warn);
  expect(accentFor("smoke", "clear")).toBe(ACCENT.off);
  expect(accentFor("carbonMonoxide", "detected")).toBe(ACCENT.warn);
  expect(accentFor("carbonMonoxide", "clear")).toBe(ACCENT.off);
  expect(accentFor("tamper", "detected")).toBe(ACCENT.warn);
  expect(accentFor("tamper", "clear")).toBe(ACCENT.off);
  expect(accentFor("shock", "detected")).toBe(ACCENT.warn);
  expect(accentFor("shock", "clear")).toBe(ACCENT.off);
  expect(accentFor("sound", "detected")).toBe(ACCENT.warn);
  expect(accentFor("sound", "not detected")).toBe(ACCENT.off);
  expect(accentFor("acceleration", "active")).toBe(ACCENT.warn);
  expect(accentFor("acceleration", "inactive")).toBe(ACCENT.off);
  expect(labelFor("smoke", "detected")).toBe("Smoke");
  expect(labelFor("sound", "not detected")).toBe("Quiet");
});

it("rings the two actuators the way it rings a shade, minus the open garage", () => {
  // A valve the user closed is a state they set, not an alarm; a garage door
  // left open is the entire reason that key is on the deck.
  expect(accentFor("valve", "open")).toBe(RESTING_ACCENT);
  expect(accentFor("valve", "closed")).toBe(ACCENT.off);
  expect(accentFor("door", "open")).toBe(ACCENT.warn);
  expect(accentFor("door", "opening")).toBe(ACCENT.warn);
  expect(accentFor("door", "closed")).toBe(ACCENT.off);
  expect(accentFor("door", "unknown")).toBeUndefined();
});

it("reads a temperature on the scale it is told, defaulting to Fahrenheit", () => {
  // 21 is a warm room in Celsius and a freezing one in Fahrenheit, and there is
  // nothing in the value to tell them apart — the unit has to be supplied.
  expect(accentFor("temperature", 21, "C")).toBe(accentFor("temperature", 69.8, "F"));
  expect(accentFor("temperature", 21, "C")).not.toBe(accentFor("temperature", 21));
  // No unit means Fahrenheit, which is what every reading was already read as.
  expect(accentFor("temperature", 70)).toBe(accentFor("temperature", 70, "F"));

  expect(temperatureUnitFrom("°C")).toBe("C");
  expect(temperatureUnitFrom("F")).toBe("F");
  // A unit belonging to some other attribute, or none at all, narrows nothing.
  expect(temperatureUnitFrom("%")).toBeUndefined();
  expect(temperatureUnitFrom(undefined)).toBeUndefined();
});

it("never spends red on a device reading: red belongs to connection faults alone", () => {
  // The whole point of the palette. A device the user simply switched off must
  // never look like a device that is broken — and neither must a tired battery.
  // Only icon.ts draws ACCENT.error, and only for offline/unauthorized/missing.
  for (const [attribute, style] of Object.entries(ATTRIBUTE_STYLES)) {
    for (const value of [...Object.keys(style.labels ?? {}), 0, 1, 19, 50, 100]) {
      // Both scales: a Celsius reading takes a different branch of the
      // temperature accent than the same number in Fahrenheit. Through
      // `accentFor`, so a Threshold Ladder stage is covered as well as `accent`.
      for (const unit of ["F", "C"] as const) {
        expect(accentFor(attribute, value, unit), `${attribute}=${value}${unit}`).not.toBe(ACCENT.error);
      }
    }
    // Nor may a ladder be configured with it, coloured stage or not.
    for (const stage of style.thresholds ?? []) {
      expect(stage.color, `${attribute}@${stage.at}`).not.toBe(ACCENT.error);
    }
  }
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

it("scales temperature in Fahrenheit, cold to hot, onto the reading itself", () => {
  // The one scale here that assumes a unit: the hub does not reliably say
  // whether a reading is C or F, and 32-90 is the useful F range.
  expect(unitFor("temperature")).toBe("°");
  expect(accentFor("temperature", 32)).toBe(ACCENT.info);
  expect(accentFor("temperature", 90)).toBe(ACCENT.heat);
  expect(accentFor("temperature", 70)).toBe("#ffffff");
  // On the number, not the ring, and with no arc behind it.
  expect(ATTRIBUTE_STYLES.temperature.tintsText).toBe(true);
  expect(gaugeFor("temperature", 61)).toBeUndefined();
  // A hub that has never reported one must not ring freezing.
  expect(accentFor("temperature", null)).toBeUndefined();
  expect(accentFor("temperature", "unknown")).toBeUndefined();
});

type Bare = Pick<Device, "attributes" | "capabilities">;

const byValue = (
  device: Bare | undefined,
  attribute = "unstyled",
): boolean => keyControls(device as Device | undefined, { attribute }).accentByValue;

it("flags a device as value-less only when nothing in it could ever key an accent", () => {
  // A bare button: no switch/lock/shade/level, and no attribute chosen.
  expect(byValue({ attributes: {}, capabilities: ["PushableButton"] })).toBe(false);

  // Each on/off-style signal alone is enough.
  expect(byValue({ attributes: { switch: "on" }, capabilities: [] })).toBe(true);
  expect(byValue({ attributes: { lock: "locked" }, capabilities: [] })).toBe(true);
  expect(byValue({ attributes: { windowShade: "open" }, capabilities: [] })).toBe(true);
  expect(byValue({ attributes: { windowBlind: "open" }, capabilities: [] })).toBe(true);
  expect(byValue({ attributes: { position: 40 }, capabilities: [] })).toBe(true);

  // A level reading only counts for an actual dimmer, not a plug that merely reports one.
  expect(byValue({ attributes: { level: 60 }, capabilities: ["Switch"] })).toBe(false);
  expect(byValue({ attributes: { level: 60 }, capabilities: ["SwitchLevel"] })).toBe(true);

  // The two actuators with their own vocabulary: deviceIconState colours both
  // straight from the attribute, so their keys' Borders do vary by value.
  expect(byValue({ attributes: { door: "open" }, capabilities: ["GarageDoorControl"] })).toBe(true);
  expect(byValue({ attributes: { valve: "closed" }, capabilities: ["Valve"] })).toBe(true);

  // Only an attribute this table can accent counts, and only when chosen.
  expect(byValue({ attributes: {}, capabilities: [] }, "battery")).toBe(true);
  expect(byValue({ attributes: {}, capabilities: [] }, "pressure")).toBe(false);

  // No device yet: the Border wording stays as it was rather than flickering.
  expect(byValue(undefined)).toBe(true);
});

it("offers Decimals and a unit suffix only for a reading that is a number", () => {
  const device = (attributes: Record<string, string | number | null>) =>
    ({ attributes, capabilities: [] as string[] }) as Device;

  // The style table is the authority where it has one: `contact` prints "Open"
  // whatever a driver reports.
  expect(keyControls(device({ contact: "open" }), { attribute: "contact" }).decimals).toBe(false);
  // And the reading decides for the fields a weather driver invents.
  expect(keyControls(device({ pressure: 1013 }), { attribute: "pressure" }).decimals).toBe(true);
  expect(keyControls(device({ mode: "auto" }), { attribute: "mode" }).decimals).toBe(false);
  // Nothing read yet stays numeric — the attribute could still turn out to be
  // one, and hiding Decimals on a hunch is worse than offering it early.
  expect(keyControls(device({ pressure: null }), { attribute: "pressure" }).decimals).toBe(true);
  expect(keyControls(undefined).decimals).toBe(true);

  // Only temperature has a suffix worth arguing about.
  expect(keyControls(device({ temperature: 71 }), { attribute: "temperature" }).temperature).toBe(true);
  expect(keyControls(device({ humidity: 40 }), { attribute: "humidity" }).temperature).toBe(false);
});

it("lets the user retune a ladder's cutoffs and colours, but not its shape", () => {
  try {
    setThresholdTuning({ battery: [{ at: 10, color: "#ff00ff" }] });

    // The tuned stage moved: 15 used to be in it, 10 now is.
    expect(accentFor("battery", 15)).toBe(ACCENT.caution);
    expect(accentFor("battery", 10)).toBe("#ff00ff");
    // Stages the user did not touch keep our numbers and our colours.
    expect(accentFor("battery", 40)).toBe(ACCENT.caution);
    // And the glyph is not the user's to move — it still rides the same stage.
    expect(thresholdFor("battery", 10)?.glyph).toBe("batteryLow");
    // A tuning saved against a longer ladder than this release ships must not
    // grow one: only the stages we declare are ever consulted.
    expect(ladderFor("battery")?.length).toBe(ATTRIBUTE_STYLES.battery.thresholds?.length);
  } finally {
    setThresholdTuning(undefined);
  }
  expect(accentFor("battery", 15)).toBe(ACCENT.warn);
});

it("offers only the ladder stages that have a colour to pick", () => {
  const battery = TUNABLE_LADDERS.find((l) => l.attribute === "battery");
  expect(battery?.unit).toBe("%");
  // The 90%-and-up stage is a glyph alone — a full cell is not news, and a
  // colour well for it would be offering to paint the one reading that isn't.
  expect(battery?.stages.map((s) => s.at)).toEqual([20, 50]);
  // Indexed against the whole ladder, not the filtered list, because that is
  // what a saved tuning is indexed by.
  expect(battery?.stages.map((s) => s.index)).toEqual([0, 1]);
});

it("offers the Gauge Ring control only where an arc could actually be drawn", () => {
  const gauge = (
    device: Bare | undefined,
    attribute = "unstyled",
  ): boolean => keyControls(device as Device | undefined, { attribute }).gauge;

  // The three ways icon.ts sets state.level, in the order it tries them.
  expect(gauge({ attributes: { level: 60 }, capabilities: ["SwitchLevel"] })).toBe(true);
  expect(gauge({ attributes: { position: 40 }, capabilities: ["WindowShade"] })).toBe(true);
  expect(gauge({ attributes: {}, capabilities: [] }, "battery")).toBe(true);

  // A plug that reports a level it cannot set draws no arc, and neither does a
  // dimmer the hub has not reported a level for yet.
  expect(gauge({ attributes: { level: 60 }, capabilities: ["Switch"] })).toBe(false);
  expect(gauge({ attributes: { level: null }, capabilities: ["SwitchLevel"] })).toBe(false);

  // An attribute with no gauge bounds, and a bare switch with no attribute.
  expect(gauge({ attributes: {}, capabilities: [] }, "temperature")).toBe(false);
  expect(gauge({ attributes: { switch: "on" }, capabilities: ["Switch"] })).toBe(false);
  // An empty panel should not offer a control for an arc that cannot exist.
  expect(gauge(undefined)).toBe(false);
});

it("offers Text Size exactly when the key can print text", () => {
  const sensor = { id: "1", name: "s", label: "s", capabilities: ["ContactSensor"], commands: [], attributes: { contact: "open" } } as unknown as Device;
  // A state word stands down for its glyph, and prints when there is none.
  expect(keyControls(sensor, {}).textSize).toBe(false);
  expect(keyControls(sensor, { iconStyle: "none" })).toMatchObject({ textSize: true, decimals: false });
  expect(deviceIconState(sensor, "online", { iconStyle: "none" }).text).toBe("Open");
});
