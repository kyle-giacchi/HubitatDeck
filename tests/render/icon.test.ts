import { expect, it } from "vitest";
import {
  deviceIconState,
  hexToHsv,
  hsvToCss,
  hsvToHex,
  kelvinToCss,
  RENDER_CACHE_MAX,
  renderCacheSize,
  renderIcon,
  statusIconState,
  TEXT_SIZE_DEFAULT,
  TEXT_SIZE_RANGE,
} from "../../src/render/icon";
import type { Device } from "../../src/hubitat/types";
import { ACCENT } from "../../src/render/style";
import { GLYPHS } from "../../src/render/glyph";

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

function device(attributes: Device["attributes"], capabilities: string[] = ["Switch"]): Device {
  return { id: "1", name: "Driver", label: "Kitchen Light", room: "", capabilities, commands: [], attributes };
}

it("renders a base64 svg data uri at 144x144", () => {
  const svg = decode(renderIcon({ kind: "ok", on: true }));
  expect(svg).toContain("<svg");
  expect(svg).toContain('width="144"');
  expect(svg).toContain('height="144"');
});

it("escapes text so a device label cannot break the svg", () => {
  const svg = decode(renderIcon({ kind: "ok", text: 'A & B <"x">' }));
  expect(svg).toContain("A &amp; B &lt;");
  expect(svg).not.toContain('<"x">');
});

it("escapes a hostile color so it cannot break out of the fill attribute", () => {
  const hostile = '"/><script>alert(1)</script>';
  const svg = decode(renderIcon({ kind: "ok", color: hostile }));
  expect(svg).not.toContain(hostile);
  expect(svg).not.toContain("<script>");
  expect(svg).toContain("&quot;/&gt;&lt;script&gt;");
});

it("draws a level arc only when a level is supplied", () => {
  expect(decode(renderIcon({ kind: "ok", on: true, level: 50 }))).toContain("stroke-dasharray");
  expect(decode(renderIcon({ kind: "ok", on: true }))).not.toContain("stroke-dasharray");
});

it("embeds a custom icon when one is given", () => {
  const svg = decode(renderIcon({ kind: "ok", on: true, customIcon: "data:image/png;base64,AAAA" }));
  expect(svg).toContain("<image");
  expect(svg).toContain("data:image/png;base64,AAAA");
});

it("returns the identical string for an unchanged state", () => {
  const first = renderIcon({ kind: "ok", on: true, level: 50 });
  const second = renderIcon({ kind: "ok", on: true, level: 50 });
  // Same reference, not merely equal: an unchanged key must not re-render.
  expect(second).toBe(first);
  expect(renderIcon({ kind: "ok", on: true, level: 51 })).not.toBe(first);
});

it("converts hubitat 0-100 hue and saturation to css", () => {
  // Hubitat hue 0-100 maps onto 0-360 degrees.
  expect(hsvToCss(0, 100, 100)).toBe("hsl(0, 100%, 57%)");
  expect(hsvToCss(50, 100, 100)).toBe("hsl(180, 100%, 57%)");
  // Level scales lightness so a dim bulb reads as dim, but floors at 22%: this
  // colour fills the glyph, and near-black on a dark face is a blank key.
  expect(hsvToCss(0, 100, 40)).toBe("hsl(0, 100%, 36%)");
  expect(hsvToCss(0, 100, 0)).toBe("hsl(0, 100%, 22%)");
});

it("maps colour temperature to warm and cool", () => {
  expect(kelvinToCss(2000)).toMatch(/^#/);
  expect(kelvinToCss(6500)).toMatch(/^#/);
  expect(kelvinToCss(2000)).not.toBe(kelvinToCss(6500));
});

it("rings the two actuators that speak neither switch nor shade", () => {
  // A Device Control key on a garage door or a valve passes no attribute, so
  // before this the key drew its glyph and nothing else. The word itself stays
  // off: the open/closed glyph already says it, the same rule every state word
  // follows — textStyle "on" is how you ask for it back.
  const garage = deviceIconState(device({ door: "open" }, ["GarageDoorControl"]), "online");
  expect(garage.color).toBe(ACCENT.warn);
  expect(garage.text).toBeUndefined();
  expect(
    deviceIconState(device({ door: "open" }, ["GarageDoorControl"]), "online", { textStyle: "on" }).text,
  ).toBe("Open");

  const valve = deviceIconState(device({ valve: "closed" }, ["Valve"]), "online");
  expect(valve.color).toBe(ACCENT.off);
  expect(valve.text).toBeUndefined();

  // An explicitly chosen attribute still wins, the same as everywhere else.
  const chosen = deviceIconState(device({ door: "open", battery: 90 }, ["GarageDoorControl"]), "online", {
    attribute: "battery",
  });
  expect(chosen.text).toBe("90%");
});

it("reads a temperature on the unit it is given", () => {
  const d = device({ temperature: 21 }, ["TemperatureMeasurement"]);
  const asC = deviceIconState(d, "online", { attribute: "temperature", temperatureUnit: "C" });
  const asF = deviceIconState(d, "online", { attribute: "temperature" });
  // Only the tint knows that 21°C is a warm room and 21°F is a freezing one.
  expect(asC.textColor).not.toBe(asF.textColor);
  // A declared scale is printed; an undeclared one is read as Fahrenheit for
  // the tint but must not claim an "F" nobody said.
  expect(asC.text).toBe("21°C");
  expect(asF.text).toBe("21°");
});

it("lets a key state its own temperature suffix without moving the scale", () => {
  const d = device({ temperature: 21 }, ["TemperatureMeasurement"]);
  const as = (unitStyle: string) =>
    deviceIconState(d, "online", { attribute: "temperature", temperatureUnit: "C", unitStyle });
  expect(as("deg").text).toBe("21°");
  expect(as("F").text).toBe("21°F");
  // The override is the printed suffix alone: 21 is still read on the Celsius
  // scale, so a key labelled °F tints as the warm room it is. Mislabelling a
  // reading is the user's call; silently reinterpreting it would not be.
  expect(as("F").textColor).toBe(as("deg").textColor);
  // Junk from a hand-edited settings file falls back to automatic.
  expect(as("kelvin").text).toBe("21°C");
});

it("derives each of the four failure states", () => {
  const d = device({ switch: "on" });
  expect(deviceIconState(d, "unconfigured").kind).toBe("unconfigured");
  expect(deviceIconState(d, "unauthorized").kind).toBe("unauthorized");
  expect(deviceIconState(d, "offline").kind).toBe("offline");
  // Online but the hub has no such device: a rename or deletion, not a network fault.
  expect(deviceIconState(undefined, "online").kind).toBe("missing");
});

// Hub Control has no device, so it calls statusIconState directly instead of
// deviceIconState. These are the two callers that must agree.
it("reports hub failure identically for a device key and a deviceless key", () => {
  for (const status of ["unconfigured", "unauthorized", "offline"] as const) {
    expect(statusIconState(status, "icon")).toEqual(
      deviceIconState(device({ switch: "on" }), status, { customIcon: "icon" }),
    );
  }
  // "connecting" and "online" are the hub's working states: no failure to report.
  expect(statusIconState("connecting")).toBeUndefined();
  expect(statusIconState("online")).toBeUndefined();
});

it("derives switch, level, colour, and lock state", () => {
  expect(deviceIconState(device({ switch: "on" }), "online")).toMatchObject({ kind: "ok", on: true });
  expect(deviceIconState(device({ switch: "off" }), "online")).toMatchObject({ on: false });

  const dimmer = deviceIconState(device({ switch: "on", level: 60 }, ["Switch", "SwitchLevel"]), "online");
  expect(dimmer.level).toBe(60);

  const bulb = deviceIconState(
    device({ switch: "on", level: 100, hue: 50, saturation: 100 }, ["ColorControl"]),
    "online",
  );
  expect(bulb.color).toBe("hsl(180, 100%, 57%)");

  // A lock has no on/off: its ring is the lock attribute's own accent, resting
  // when locked and amber when not — the same answer whether the key names the
  // attribute or leaves it on Automatic.
  const lock = deviceIconState(device({ lock: "locked" }, ["Lock"]), "online");
  expect(lock.color).toBe(ACCENT.on);
  expect(deviceIconState(device({ lock: "unlocked" }, ["Lock"]), "online").color).toBe(ACCENT.warn);
  expect(lock.text).toBeUndefined();
});

it("reads a shade from position and windowShade, not from switch or level", () => {
  const shade = (attributes: Device["attributes"]) =>
    deviceIconState(device(attributes, ["WindowShade", "SwitchLevel"]), "online");

  // Position is the reading; the state word only rings.
  const part = shade({ windowShade: "partially open", position: 60 });
  expect(part).toMatchObject({ text: "60%", level: 60, color: ACCENT.on, glyph: GLYPHS.shadeMid });

  // Closed rings like a switch that is off, mid-travel like something in flux.
  expect(shade({ windowShade: "closed", position: 0 }).color).toBe(ACCENT.off);
  expect(deviceIconState(device({ windowShade: "opening" }, ["WindowShade"]), "online", {
    attribute: "windowShade",
    textStyle: "on",
  })).toMatchObject({ text: "Opening", color: ACCENT.warn });

  // No position reported: the glyph and the ring are all there is.
  expect(shade({ windowShade: "closed" }).text).toBeUndefined();

  // A blind speaks the same vocabulary under its own attribute name.
  const blind = deviceIconState(device({ windowBlind: "open", tilt: 30 }, ["WindowBlind"]), "online", {
    attribute: "tilt",
  });
  expect(blind).toMatchObject({ text: "30%", level: 30, color: ACCENT.on, glyph: GLYPHS.blindOpen });
});

it("formats a chosen attribute with the requested precision", () => {
  const sensor = device({ temperature: 71.53 }, ["TemperatureMeasurement"]);
  expect(deviceIconState(sensor, "online", { attribute: "temperature", decimals: 1 }).text).toBe("71.5°");
  expect(deviceIconState(sensor, "online", { attribute: "temperature" }).text).toBe("72°");
});

it("appends a unit to a known numeric attribute and to nothing else", () => {
  const d = device({ humidity: 44, battery: 88, pressure: 1013, contact: "open" }, ["Battery"]);
  expect(deviceIconState(d, "online", { attribute: "humidity" }).text).toBe("44%");
  expect(deviceIconState(d, "online", { attribute: "battery" }).text).toBe("88%");
  // No unit known for this one, and a non-numeric reading never takes one.
  expect(deviceIconState(d, "online", { attribute: "pressure" }).text).toBe("1013");
  // A binary state gets our label, not the hub's lower-case wire value.
  expect(deviceIconState(d, "online", { attribute: "contact", textStyle: "on" }).text).toBe("Open");
});

it("labels a dimmer's arc with its level, but not while it is off", () => {
  const dimmable = ["Switch", "SwitchLevel"];
  // Device Control picks no attribute, so without this a dimmer drew a bare arc.
  expect(deviceIconState(device({ switch: "on", level: 60 }, dimmable), "online").text).toBe("60%");
  // Off keys keep reporting their last level; printing it reads as a live value.
  const off = deviceIconState(device({ switch: "off", level: 60 }, dimmable), "online");
  expect(off.text).toBeUndefined();
  // And the arc goes with it — it says the same thing louder, and `level` has a
  // PERCENT gauge of its own that puts it straight back if the clear is early.
  expect(off.level).toBeUndefined();
  // An explicitly chosen attribute still wins — that is Device Status' job.
  expect(
    deviceIconState(device({ switch: "on", level: 60, temperature: 70 }, dimmable), "online", {
      attribute: "temperature",
    }).text,
  ).toBe("70°");
});

function fontSize(svg: string): number {
  const match = svg.match(/<text[^>]*font-size="(\d+)"[^>]*>(?!SETUP|AUTH)/);
  if (!match) throw new Error("no text element found");
  return Number(match[1]);
}

it("shrinks long text to fit the key instead of running off it", () => {
  // ~0.6em per glyph at 144px wide: anything past ~7 characters overflows, and
  // "Unlocked" is one of our own strings.
  for (const text of ["Unlocked", "Part Open", "1013.25"]) {
    const size = fontSize(decode(renderIcon({ kind: "ok", text })));
    expect(size * text.length * 0.6, text).toBeLessThanOrEqual(144);
  }
  // Not below legibility though: shrink-to-fit alone put a long driver string
  // at ~7px, which is not a smaller reading, it is no reading.
  expect(fontSize(decode(renderIcon({ kind: "ok", text: "pending cool then heat" })))).toBeGreaterThanOrEqual(16);
});

it("draws a reading at the requested size, and at 60px when none is asked for", () => {
  // A weather key is its number. At half this it read as a footnote.
  expect(fontSize(decode(renderIcon({ kind: "ok", text: "72°" })))).toBe(TEXT_SIZE_DEFAULT);
  expect(fontSize(decode(renderIcon({ kind: "ok", text: "72°", textSize: 24 })))).toBe(24);
  // The same size whether or not it shares the key: the icon is what gives way.
  expect(fontSize(decode(renderIcon({ kind: "ok", text: "72°", glyph: GLYPHS.bulbOff })))).toBe(
    TEXT_SIZE_DEFAULT,
  );
  // Shrink-to-fit still outranks it — a size that runs off the key is no size.
  expect(fontSize(decode(renderIcon({ kind: "ok", text: "Unlocked", textSize: 72 })))).toBeLessThan(72);
});

it("holds a hand-edited size to the range the inspector offers", () => {
  const sized = (textSize: number) =>
    deviceIconState(device({ temperature: 72 }, ["TemperatureMeasurement"]), "online", {
      attribute: "temperature",
      textSize,
    }).textSize;

  expect(sized(TEXT_SIZE_RANGE.max)).toBe(TEXT_SIZE_RANGE.max);
  expect(sized(TEXT_SIZE_RANGE.min)).toBe(TEXT_SIZE_RANGE.min);
  // Out of range falls back to the default rather than to a blank key.
  expect(sized(400)).toBeUndefined();
  expect(sized(0)).toBeUndefined();
  expect(sized(NaN)).toBeUndefined();
});

it("moves the badge clear of the bottom title strip", () => {
  // manifest.json aligns every action's title to the bottom, so a badge drawn
  // there stacks under whatever the user typed.
  const y = Number(decode(renderIcon({ kind: "unconfigured" })).match(/<text[^>]*y="(\d+)"/)![1]);
  expect(y).toBeLessThan(72);
});

it("keeps a custom icon and a reading from overlapping", () => {
  const withText = decode(renderIcon({ kind: "ok", on: true, text: "72°", customIcon: "data:x" }));
  const image = withText.match(/<image[^>]*>/)![0];
  const imageBottom = Number(image.match(/y="(\d+)"/)![1]) + Number(image.match(/height="(\d+)"/)![1]);
  const textTop = Number(withText.match(/<text[^>]*y="(\d+)"/)![1]) - fontSize(withText);
  expect(imageBottom).toBeLessThanOrEqual(textTop);

  // Without text the icon still gets the full centre.
  expect(decode(renderIcon({ kind: "ok", on: true, customIcon: "data:x" }))).toContain('width="80"');
});

function backgroundFill(svg: string): string {
  const match = svg.match(/<rect[^>]*fill="([^"]*)"/);
  if (!match) throw new Error("no background rect found");
  return match[1];
}

it("renders each error state visually distinct from ok and from each other", () => {
  const ok = decode(renderIcon({ kind: "ok", on: true }));
  const unconfigured = decode(renderIcon({ kind: "unconfigured" }));
  const unauthorized = decode(renderIcon({ kind: "unauthorized" }));
  const offline = decode(renderIcon({ kind: "offline" }));
  const missing = decode(renderIcon({ kind: "missing" }));

  const named = { ok, unconfigured, unauthorized, offline, missing };
  const entries = Object.entries(named);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [nameA, svgA] = entries[i];
      const [nameB, svgB] = entries[j];
      expect(svgA, `${nameA} vs ${nameB} full markup`).not.toBe(svgB);
    }
  }

  // The three faults deliberately share one red face — that is the signal, and
  // splitting it into three near-identical reds would say nothing. What must
  // hold is that the face separates "broken" from "working" at a glance, and
  // that the badge or slash is what tells the three faults apart.
  for (const fault of [unauthorized, offline, missing]) {
    expect(backgroundFill(fault)).toBe(ACCENT.error);
  }
  for (const fine of [ok, unconfigured]) {
    expect(backgroundFill(fine)).not.toBe(ACCENT.error);
  }
  expect(backgroundFill(ok)).not.toBe(backgroundFill(unconfigured));

  // Each error state also carries a distinguishing marker (badge text or offline slash).
  expect(unconfigured).toContain("SETUP");
  expect(unauthorized).toContain("AUTH");
  expect(missing).toContain(">?<");
  expect(offline).toContain("<line");
  expect(ok).not.toContain("<line");
});

it("hsvToCss and kelvinToCss hold at their boundaries", () => {
  expect(hsvToCss(100, 0, 0)).toBe("hsl(360, 0%, 22%)");
  expect(hsvToCss(100, 100, 100)).toBe("hsl(360, 100%, 57%)");
  // Kelvin is clamped to the range real bulbs support.
  expect(kelvinToCss(1000)).toBe(kelvinToCss(2000));
  expect(kelvinToCss(9000)).toBe(kelvinToCss(6500));
});

it("keys the cache on every field of IconState, not a hand-picked subset", () => {
  // Each pair below differs in exactly one field, and that field is visible
  // in the rendered markup, so a total cache key must never collide them.
  expect(renderIcon({ kind: "ok", on: true })).not.toBe(renderIcon({ kind: "ok", on: false }));
  expect(renderIcon({ kind: "ok", level: 10 })).not.toBe(renderIcon({ kind: "ok", level: 11 }));
  expect(renderIcon({ kind: "ok", color: "#111" })).not.toBe(renderIcon({ kind: "ok", color: "#222" }));
  expect(renderIcon({ kind: "ok", text: "a" })).not.toBe(renderIcon({ kind: "ok", text: "b" }));
  expect(renderIcon({ kind: "ok", customIcon: "data:x" })).not.toBe(renderIcon({ kind: "ok", customIcon: "data:y" }));
});

/** The state ring: the inset stroked rect, as opposed to the filled face. */
function ringStroke(svg: string): string | undefined {
  return svg.match(/<rect[^>]*stroke="([^"]*)"/)?.[1];
}

it("signals device state with the ring and leaves a plain stat's unringed", () => {
  const sensor = device({ pressure: 1013, battery: 88 }, ["PressureMeasurement", "Battery"]);
  const state = deviceIconState(sensor, "online", { attribute: "pressure" });
  expect(state.on).toBeUndefined(); // a sensor has no switch or lock: no on/off concept

  // A healthy reading must not read as a fault, so a sensor gets no state ring
  // at all — and never the auth-failure red it sits next to on the deck.
  expect(ringStroke(decode(renderIcon(state)))).toBeUndefined();
  expect(backgroundFill(decode(renderIcon(state)))).not.toBe(
    backgroundFill(decode(renderIcon({ kind: "unauthorized" }))),
  );

  // A genuine on/off device rings, on a face dark enough to read text against.
  expect(ringStroke(decode(renderIcon({ kind: "ok", on: true })))).toBe("#3ddc84");
  expect(ringStroke(decode(renderIcon({ kind: "ok", on: false })))).toBe(ACCENT.off);
  expect(backgroundFill(decode(renderIcon({ kind: "ok", on: true })))).toBe("#1c1c1c");

  // A colour bulb's own colour wins the ring, so the key reads as that colour.
  expect(ringStroke(decode(renderIcon({ kind: "ok", on: true, color: "hsl(180, 100%, 50%)" })))).toBe(
    "hsl(180, 100%, 50%)",
  );
});

it("Border's visibility is independent of Color Method", () => {
  const sensor = device({ pressure: 1013 }, ["PressureMeasurement"]);

  // "Active On" (default): unchanged, no signal means no ring.
  const active = deviceIconState(sensor, "online", { attribute: "pressure" });
  expect(ringStroke(decode(renderIcon(active)))).toBeUndefined();

  // "Always On": a ring even with nothing to colour it, falling back to grey.
  const always = deviceIconState(sensor, "online", { attribute: "pressure", borderStyle: "always" });
  expect(ringStroke(decode(renderIcon(always)))).toBe(ACCENT.off);

  // "Off": no ring even on a device that would otherwise draw one.
  const button = device({ switch: "on" }, ["Switch"]);
  const off = deviceIconState(button, "online", { borderStyle: "off" });
  expect(ringStroke(decode(renderIcon(off)))).toBeUndefined();
  // The icon's own fill is untouched by Border — only the ring disappears.
  expect(off.color).toBe(ACCENT.on);
});

function glyphFill(svg: string): string {
  const match = svg.match(/<g transform="translate[^"]*" fill="([^"]*)"/);
  if (!match) throw new Error("no glyph group found");
  return match[1];
}

it("fills the glyph with the same colour as the ring, and white when there is none", () => {
  const glyph = GLYPHS.bulbOff;
  // The icon is what the eye lands on first; it must not disagree with the ring.
  expect(glyphFill(decode(renderIcon({ kind: "ok", on: true, glyph })))).toBe(ACCENT.on);
  expect(glyphFill(decode(renderIcon({ kind: "ok", on: false, glyph })))).toBe(ACCENT.off);
  expect(glyphFill(decode(renderIcon({ kind: "ok", on: true, color: ACCENT.warn, glyph })))).toBe(ACCENT.warn);

  // A sensor has no state to colour, and a fault has already flooded the face —
  // a red glyph on a red key is invisible. Both fall back to white.
  expect(glyphFill(decode(renderIcon({ kind: "ok", text: "71°", glyph })))).toBe("#ffffff");
  for (const kind of ["offline", "unauthorized", "missing"] as const) {
    expect(glyphFill(decode(renderIcon({ kind, glyph }))), kind).toBe("#ffffff");
  }
});

it("never renders a glyph too dark to see against the face", () => {
  // The bulb colour now fills the glyph, so the old near-black at low dim levels
  // would have been a blank key rather than merely a dark ring.
  for (const level of [0, 1, 5, 20, 100]) {
    const lightness = Number(hsvToCss(50, 100, level).match(/(\d+)%\)$/)![1]);
    expect(lightness, `level ${level}`).toBeGreaterThanOrEqual(22);
  }
});

it("bounds the render cache and still returns the same string on a hit", () => {
  // Sensor text is free-form, so the key space is open-ended: a plugin left
  // running for weeks must not accumulate an entry per distinct reading.
  for (let i = 0; i < RENDER_CACHE_MAX * 2; i++) renderIcon({ kind: "ok", text: `reading-${i}` });
  // 1000 distinct keys went in; eviction is the only way the cap can hold.
  expect(renderCacheSize()).toBe(RENDER_CACHE_MAX);

  const first = renderIcon({ kind: "ok", text: "hot" });
  expect(renderIcon({ kind: "ok", text: "hot" })).toBe(first); // a hit still serves the same render
  expect(renderCacheSize()).toBe(RENDER_CACHE_MAX); // and the cap holds across both
});

it("gives a sensor a glyph, a label, a ring, and an arc from its own attribute", () => {
  const door = device({ contact: "open" }, ["ContactSensor"]);
  const open = deviceIconState(door, "online", { attribute: "contact", textStyle: "on" });
  expect(open.text).toBe("Open");
  expect(open.color).toBe(ACCENT.warn);
  expect(open.glyph).toBe(GLYPHS.contactOpen);
  // Nothing bounded to draw an arc from.
  expect(open.level).toBeUndefined();

  const cell = device({ battery: 12 }, ["Battery"]);
  const low = deviceIconState(cell, "online", { attribute: "battery" });
  expect(low.text).toBe("12%");
  expect(low.color).toBe(ACCENT.warn);
  expect(low.level).toBe(12);
  expect(low.glyph).toBe(GLYPHS.batteryLow);
});

it("ranks a bulb's own colour above an attribute accent, and both above on/off", () => {
  // A colour bulb still reads as its colour, which is the point of the key.
  const bulb = device({ switch: "on", level: 100, hue: 50, saturation: 100, battery: 5 }, [
    "ColorControl",
    "Battery",
  ]);
  expect(deviceIconState(bulb, "online", { attribute: "battery" }).color).toBe("hsl(180, 100%, 57%)");

  // No bulb colour, so the attribute wins over the switch's plain green.
  const plug = device({ switch: "on", battery: 5 }, ["Switch", "Battery"]);
  expect(deviceIconState(plug, "online", { attribute: "battery" }).color).toBe(ACCENT.warn);

  // No attribute accent, so on/off is the fallback — via `on`, as before.
  const plain = device({ switch: "on", pressure: 1013 }, ["Switch"]);
  const state = deviceIconState(plain, "online", { attribute: "pressure" });
  expect(state.color).toBeUndefined();
  expect(state.on).toBe(true);
});

it("leaves an attribute the table has never heard of exactly as it was", () => {
  const d = device({ pressure: 1013 }, ["PressureMeasurement"]);
  const state = deviceIconState(d, "online", { attribute: "pressure" });
  expect(state.text).toBe("1013");
  expect(state.color).toBeUndefined();
  expect(state.level).toBeUndefined();
  // And no glyph: the reading is all this key has to say.
  expect(state.glyph).toBeUndefined();
});

it("paints a temperature reading from cold to hot and rings nothing", () => {
  const outside = (f: number) =>
    deviceIconState(device({ temperature: f }, ["TemperatureMeasurement"]), "online", {
      attribute: "temperature",
    });

  expect(outside(32).textColor).toBe(ACCENT.info); // freezing
  expect(outside(0).textColor).toBe(ACCENT.info); // and colder still, clamped
  expect(outside(70).textColor).toBe("#ffffff"); // room temperature is a number, not a state
  expect(outside(90).textColor).toBe(ACCENT.heat); // hot
  expect(outside(115).textColor).toBe(ACCENT.heat);
  // Between the stops it is a mix, not a jump.
  expect(outside(51).textColor).not.toBe(ACCENT.info);
  expect(outside(51).textColor).not.toBe("#ffffff");

  // The number is the whole key: no ring around it, no arc behind it, no glyph.
  const state = outside(88);
  expect(state.color).toBeUndefined();
  expect(state.level).toBeUndefined();
  expect(state.glyph).toBeUndefined();
  expect(decode(renderIcon(state))).toContain(`fill="${state.textColor}"`);

  // Turning the accent off puts it back to plain white.
  const off = deviceIconState(device({ temperature: 12 }, ["TemperatureMeasurement"]), "online", {
    attribute: "temperature",
    accentStyle: "none",
  });
  expect(off.textColor).toBeUndefined();

  // A number the table has no scale for is white either way.
  const plain = device({ humidity: 40 }, ["RelativeHumidityMeasurement"]);
  const humid = deviceIconState(plain, "online", { attribute: "humidity" });
  expect(humid.color).toBeUndefined();
  expect(humid.textColor).toBeUndefined();
});

it("rings a value-less device statically in the global default colour", () => {
  const button = device({}, ["PushableButton"]);

  // No switch, lock, shade, level, or attribute — nothing else set a colour or
  // an on/off state, so the fallback applies.
  const withDefault = deviceIconState(button, "online", { defaultAccentColor: "#123456" });
  expect(withDefault.color).toBe("#123456");
  expect(withDefault.on).toBeUndefined();

  // No global colour configured yet: no ring rather than a bogus one.
  expect(deviceIconState(button, "online").color).toBeUndefined();

  // "Fixed colour" and "None" are untouched — the fallback only fires on "".
  const custom = deviceIconState(button, "online", {
    accentStyle: "custom",
    accentColor: "#abcdef",
    defaultAccentColor: "#123456",
  });
  expect(custom.color).toBe("#abcdef");
  const none = deviceIconState(button, "online", { accentStyle: "none", defaultAccentColor: "#123456" });
  expect(none.color).toBeUndefined();
});

it("reaches the attribute-driven devices the old ranking locked it out of", () => {
  // The bug ADR-0006 intended to fix but couldn't: these attributes returned a
  // literal green, which filled the colour slot, so the global setting found
  // nothing to fill and never reached them. They now yield it instead.
  const resting: Array<[string, Record<string, string | number>, string[]]> = [
    ["presence", { presence: "present" }, ["PresenceSensor"]],
    ["valve", { valve: "open" }, ["Valve"]],
    ["battery", { battery: 80 }, ["Battery"]],
    ["lock", { lock: "locked" }, ["Lock"]],
  ];
  for (const [attribute, attributes, capabilities] of resting) {
    const state = deviceIconState(device(attributes, capabilities), "online", {
      attribute,
      defaultAccentColor: "#123456",
    });
    expect(state.color, attribute).toBe("#123456");
  }

  // The marker never survives, even with no global colour set — it falls back
  // to the built-in green rather than leaving "resting" in the SVG.
  const noGlobal = deviceIconState(device({ presence: "present" }, ["PresenceSensor"]), "online", {
    attribute: "presence",
  });
  expect(noGlobal.color).toBe(ACCENT.on);

  // The other half of the same rule: an inactive binary state is grey, and the
  // global accent must not reach it. This is what a bare `undefined` used to
  // let through — a closed window and a clear motion sensor rang on-state.
  const inactive: Array<[string, Record<string, string | number>, string[]]> = [
    ["contact", { contact: "closed" }, ["ContactSensor"]],
    ["motion", { motion: "inactive" }, ["MotionSensor"]],
    ["door", { door: "closed" }, ["DoorControl"]],
    ["windowShade", { windowShade: "closed" }, ["WindowShade"]],
    ["presence", { presence: "not present" }, ["PresenceSensor"]],
    ["water", { water: "dry" }, ["WaterSensor"]],
    ["smoke", { smoke: "clear" }, ["SmokeDetector"]],
  ];
  for (const [attribute, attributes, capabilities] of inactive) {
    const state = deviceIconState(device(attributes, capabilities), "online", {
      attribute,
      defaultAccentColor: "#123456",
    });
    expect(state.color, attribute).toBe(ACCENT.off);
  }

  // A tinted reading spends its colour on the number, so the global accent must
  // not ring it as well — the ring would contradict the tint.
  const temp = deviceIconState(device({ temperature: 71 }, ["TemperatureMeasurement"]), "online", {
    attribute: "temperature",
    defaultAccentColor: "#123456",
  });
  expect(temp.color).toBeUndefined();
  expect(temp.textColor).toBeDefined();

  // A threshold still outranks the global colour: that is the whole point of it.
  const wet = deviceIconState(device({ water: "wet" }, ["WaterSensor"]), "online", {
    attribute: "water",
    defaultAccentColor: "#123456",
  });
  expect(wet.color).toBe(ACCENT.warn);
});

it("also stands in for the built-in on-state green on a real switch/lock", () => {
  // "On" with no bulb colour or tinted attribute gets the global default too
  // — one setting recolours every action's on-state ring, not just buttons'.
  const onSwitch = deviceIconState(device({ switch: "on" }), "online", { defaultAccentColor: "#123456" });
  expect(onSwitch.on).toBe(true);
  expect(onSwitch.color).toBe("#123456");

  // "Off" is untouched — only the on-state green is being replaced. The switch
  // style names the off grey outright now that Automatic reads the attribute;
  // it is the same grey `accent()` fell back to from `on: false`.
  const offSwitch = deviceIconState(device({ switch: "off" }), "online", { defaultAccentColor: "#123456" });
  expect(offSwitch.on).toBe(false);
  expect(offSwitch.color).toBe(ACCENT.off);

  // A bulb's own colour still wins over the global default.
  const coloredBulb = deviceIconState(device({ switch: "on", hue: 50, saturation: 100 }), "online", {
    defaultAccentColor: "#123456",
  });
  expect(coloredBulb.color).not.toBe("#123456");

  // No global colour configured yet: falls back to the built-in on green.
  expect(deviceIconState(device({ switch: "on" }), "online").color).toBe(ACCENT.on);
});

it("keeps the dimmer arc rules the table migration could have quietly dropped", () => {
  const dimmable = ["Switch", "SwitchLevel"];
  // The arc is gated on the capability, not merely on a `level` attribute
  // existing — a plug that reports level is not a dimmer.
  expect(deviceIconState(device({ switch: "on", level: 60 }, dimmable), "online").level).toBe(60);
  expect(deviceIconState(device({ switch: "on", level: 60 }, ["Switch"]), "online").level).toBeUndefined();
  // Off keys keep reporting their last level; printing it reads as a live value.
  expect(deviceIconState(device({ switch: "off", level: 60 }, dimmable), "online").text).toBeUndefined();
});

it("draws a built-in glyph, and lets the user's own icon beat it", () => {
  const glyph = "M4 4h16v16H4z";
  const drawn = decode(renderIcon({ kind: "ok", on: true, glyph }));
  expect(drawn).toContain(glyph);
  expect(drawn).toContain("<path");

  // A custom icon is an explicit choice; the glyph is a guess. The guess loses.
  const both = decode(renderIcon({ kind: "ok", on: true, glyph, customIcon: "data:x" }));
  expect(both).toContain("<image");
  expect(both).not.toContain(glyph);
});

it("gives a glyph the same slot a custom icon gets, text or no text", () => {
  const glyph = "M4 4h16v16H4z";
  // Scaled from the 24-unit box into the 80px slot when it has the key to
  // itself, and into the 60px slot when a small reading needs room beneath it.
  expect(decode(renderIcon({ kind: "ok", glyph }))).toContain(`scale(${80 / 24})`);
  expect(decode(renderIcon({ kind: "ok", glyph, text: "72°", textSize: 24 }))).toContain(
    `scale(${60 / 24})`,
  );

  // A big reading takes the room from the glyph, not from the title strip.
  const big = decode(renderIcon({ kind: "ok", glyph, text: "72°" }));
  const size = Number(big.match(/scale\(([\d.]+)\)/)![1]) * 24;
  expect(size).toBeLessThan(60);
  expect(14 + size).toBeLessThanOrEqual(112 - fontSize(big));
});

it("keys the render cache on the glyph too", () => {
  expect(renderIcon({ kind: "ok", glyph: "M0 0h1v1H0z" })).not.toBe(
    renderIcon({ kind: "ok", glyph: "M0 0h2v2H0z" }),
  );
});

it("lets the user overrule each automatic choice independently", () => {
  const d = device({ switch: "on", battery: 12 }, ["Switch", "Battery"]);
  const auto = deviceIconState(d, "online", { attribute: "battery" });
  expect(auto.glyph).toBe(GLYPHS.switchOn);
  expect(auto.color).toBe(ACCENT.warn);
  expect(auto.level).toBe(12);

  // Each override moves one thing and leaves the other two alone.
  const noIcon = deviceIconState(d, "online", { attribute: "battery", iconStyle: "none" });
  expect(noIcon.glyph).toBeUndefined();
  expect(noIcon.color).toBe(ACCENT.warn);
  expect(noIcon.level).toBe(12);

  // The override names the family; the switch being on still picks the half.
  const named = deviceIconState(d, "online", { attribute: "battery", iconStyle: "bulbOff" });
  expect(named.glyph).toBe(GLYPHS.bulbOn);

  const noGauge = deviceIconState(d, "online", { attribute: "battery", gaugeStyle: "off" });
  expect(noGauge.level).toBeUndefined();
  expect(noGauge.glyph).toBe(GLYPHS.switchOn);
  expect(noGauge.text).toBe("12%");
});

it("silences or fixes the ring on request", () => {
  const d = device({ switch: "on", battery: 12 }, ["Switch", "Battery"]);

  // "none" has to clear `on` as well as `color`: accent() falls back to on/off,
  // so clearing only the colour would leave the key ringed green anyway.
  const silent = deviceIconState(d, "online", { attribute: "battery", accentStyle: "none" });
  expect(silent.color).toBeUndefined();
  expect(silent.on).toBeUndefined();
  expect(ringStroke(decode(renderIcon(silent)))).toBeUndefined();

  // "Override On Color" replaces the *on-state* colour and nothing else, so a
  // low battery still rings amber under it — notable outranks a per-key accent
  // exactly as it outranks the global one.
  const overridden = deviceIconState(d, "online", {
    attribute: "battery",
    accentStyle: "custom",
    accentColor: "#ff00ff",
  });
  expect(overridden.color).toBe(ACCENT.warn);

  // It does reach the on-state itself, over a bulb's own colour: both answer
  // "what colour is this key when it's on", and the user's answer wins.
  const bulb = device({ switch: "on", hue: 50, saturation: 100, level: 100 }, ["ColorControl"]);
  expect(
    deviceIconState(bulb, "online", { accentStyle: "custom", accentColor: "#ff00ff" }).color,
  ).toBe("#ff00ff");
  expect(
    deviceIconState(device({ switch: "on" }), "online", {
      attribute: "switch",
      accentStyle: "custom",
      accentColor: "#ff00ff",
    }).color,
  ).toBe("#ff00ff");

  // And it obeys the same grey rule the global accent does: an inactive state
  // is grey under an override too, which is what a paint-everything "Fixed
  // colour" got wrong — an away presence sensor wore the on colour.
  for (const [attribute, attributes, capabilities] of [
    ["switch", { switch: "off" }, ["Switch"]],
    ["presence", { presence: "not present" }, ["PresenceSensor"]],
    ["contact", { contact: "closed" }, ["ContactSensor"]],
    ["motion", { motion: "inactive" }, ["MotionSensor"]],
  ] as Array<[string, Record<string, string | number>, string[]]>) {
    const state = deviceIconState(device(attributes, capabilities), "online", {
      attribute,
      accentStyle: "custom",
      accentColor: "#ff00ff",
    });
    expect(state.color, attribute).toBe(ACCENT.off);
  }

  // "custom" with nothing picked yet must not blank the ring mid-edit.
  expect(deviceIconState(d, "online", { attribute: "battery", accentStyle: "custom" }).color).toBe(
    ACCENT.warn,
  );
  expect(
    deviceIconState(device({ switch: "on" }), "online", { attribute: "switch", accentStyle: "custom" })
      .color,
  ).toBe(ACCENT.on);
});

it("paints the gauge with the Border's colour unless told otherwise", () => {
  const d = device({ switch: "on", battery: 12 }, ["Switch", "Battery"]);
  const arc = (svg: string) =>
    /stroke="([^"]+)"[^>]*stroke-dasharray/.exec(svg)?.[1] ??
    /stroke-dasharray[^>]*stroke="([^"]+)"/.exec(svg)?.[1];

  // Inherited: one object, one colour. The low-battery amber reaches both.
  const auto = deviceIconState(d, "online", { attribute: "battery" });
  expect(auto.levelColor).toBeUndefined();
  expect(arc(decode(renderIcon(auto)))).toBe(ACCENT.warn);

  const fixed = deviceIconState(d, "online", {
    attribute: "battery",
    gaugeStyle: "custom",
    gaugeColor: "#00ffff",
  });
  // The arc alone — overriding it must not silently restyle the Border too.
  expect(fixed.color).toBe(ACCENT.warn);
  expect(arc(decode(renderIcon(fixed)))).toBe("#00ffff");

  // No arc to paint: a colour with nothing to colour would still be its own
  // render-cache key, so the same drawn key would be cached twice.
  const wordy = device({ switch: "on" }, ["Switch"]);
  expect(
    deviceIconState(wordy, "online", { gaugeStyle: "custom", gaugeColor: "#00ffff" }).levelColor,
  ).toBeUndefined();
  // And "custom" with nothing picked yet leaves the arc where it was.
  expect(
    deviceIconState(d, "online", { attribute: "battery", gaugeStyle: "custom" }).levelColor,
  ).toBeUndefined();
});

it("treats an empty or unrecognised override as automatic", () => {
  const d = device({ switch: "on", battery: 12 }, ["Switch", "Battery"]);
  const auto = deviceIconState(d, "online", { attribute: "battery" });
  for (const opts of [
    { iconStyle: "", accentStyle: "", gaugeStyle: "" },
    { iconStyle: "nonsense", accentStyle: "nonsense", gaugeStyle: "nonsense" },
  ]) {
    expect(deviceIconState(d, "online", { attribute: "battery", ...opts })).toEqual(auto);
  }
});

it("still overrides on a key that has no attribute, which is Device Control's case", () => {
  const dimmer = device({ switch: "on", level: 60 }, ["Switch", "SwitchLevel"]);
  expect(deviceIconState(dimmer, "online", { iconStyle: "none" }).glyph).toBeUndefined();
  expect(deviceIconState(dimmer, "online", { gaugeStyle: "off" }).level).toBeUndefined();
  expect(deviceIconState(dimmer, "online", { accentStyle: "none" }).on).toBeUndefined();
});

it("clamps negative decimals instead of throwing", () => {
  const sensor: Device = {
    id: "1", name: "D", label: "L", room: "",
    capabilities: ["TemperatureMeasurement"], commands: [],
    attributes: { temperature: 71.6 },
  };
  expect(deviceIconState(sensor, "online", { attribute: "temperature", decimals: -1 }).text).toBe("72°");
});

it("captions the key with the device's name only when asked", () => {
  const dev = {
    id: "1",
    name: "n",
    label: "Porch Light",
    room: "",
    capabilities: ["Switch"],
    commands: [],
    attributes: { switch: "on" },
  };

  expect(deviceIconState(dev, "online", { attribute: "switch" }).name).toBeUndefined();
  expect(deviceIconState(dev, "online", { attribute: "switch", showName: true }).name).toBe(
    "Porch Light",
  );

  const svg = Buffer.from(
    renderIcon({ kind: "ok", name: "Porch Light" }).split(",")[1],
    "base64",
  ).toString("utf8");
  expect(svg).toContain(">Porch Light<");
});

it("drops a state word the glyph and ring already say, but never a number", () => {
  const motion = device({ motion: "active" }, ["MotionSensor"]);
  const auto = deviceIconState(motion, "online", { attribute: "motion" });
  expect(auto.text).toBeUndefined();
  // The state still shows — as the icon and the ring, which is the point.
  expect(auto.glyph).toBe(GLYPHS.motionActive);
  expect(auto.color).toBe(ACCENT.warn);

  // A number is not a word any icon can say.
  const cell = device({ battery: 12 }, ["Battery"]);
  expect(deviceIconState(cell, "online", { attribute: "battery" }).text).toBe("12%");

  // Both overridable either way.
  expect(deviceIconState(motion, "online", { attribute: "motion", textStyle: "on" }).text).toBe("Motion");
  expect(deviceIconState(cell, "online", { attribute: "battery", textStyle: "off" }).text).toBeUndefined();

  // With no glyph to carry it, the word stays rather than leaving a blank key.
  expect(
    deviceIconState(motion, "online", { attribute: "motion", iconStyle: "none" }).text,
  ).toBe("Motion");
});

it("converts hex to Hubitat's 0-100 hue/saturation/level", () => {
  expect(hexToHsv("#ff0000")).toEqual({ hue: 0, saturation: 100, level: 100 });
  expect(hexToHsv("#00ff00")).toEqual({ hue: 33, saturation: 100, level: 100 });
  expect(hexToHsv("#0000ff")).toEqual({ hue: 67, saturation: 100, level: 100 });
  // Brightness is the picked colour's own, not the bulb's current level.
  expect(hexToHsv("#800000")).toEqual({ hue: 0, saturation: 100, level: 50 });
  // Hue is pinned at zero saturation so the same white cannot produce two values.
  expect(hexToHsv("#ffffff")).toEqual({ hue: 0, saturation: 0, level: 100 });
  expect(hexToHsv("#000000")).toEqual({ hue: 0, saturation: 0, level: 0 });
  expect(hexToHsv("FF0000")).toEqual({ hue: 0, saturation: 100, level: 100 });
});

it("rejects anything that is not a six-digit hex colour", () => {
  for (const bad of ["", "#fff", "red", '{"hue":50}', "#gggggg", "#ff00000"]) {
    expect(hexToHsv(bad)).toBeUndefined();
  }
});

it("round-trips hsv through hex", () => {
  for (const hex of ["#ff0000", "#00ff00", "#0000ff", "#123456", "#ffffff", "#000000"]) {
    const hsv = hexToHsv(hex)!;
    expect(hexToHsv(hsvToHex(hsv.hue, hsv.saturation, hsv.level))).toEqual(hsv);
  }
});

it("keeps a bulb in CT mode showing its colour temperature, not stale hue", () => {
  // hue/saturation survive the switch to CT, so without the guard the key goes
  // on rendering the colour the bulb stopped showing.
  const bulb = device(
    { switch: "on", hue: 0, saturation: 100, level: 100, colorTemperature: 6500, colorMode: "CT" },
    ["Switch", "ColorControl", "ColorTemperature"],
  );
  expect(deviceIconState(bulb, "online").color).toBe(kelvinToCss(6500));

  const rgb = { ...bulb, attributes: { ...bulb.attributes, colorMode: "RGB" } };
  expect(deviceIconState(rgb, "online").color).toBe(hsvToCss(0, 100, 100));
});
