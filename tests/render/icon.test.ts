import { expect, it } from "vitest";
import { deviceIconState, hsvToCss, kelvinToCss, renderIcon } from "../../src/render/icon";
import type { Device } from "../../src/hubitat/types";

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

function device(attributes: Device["attributes"], capabilities: string[] = ["Switch"]): Device {
  return { id: "1", name: "Driver", label: "Kitchen Light", capabilities, commands: [], attributes };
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
  expect(hsvToCss(0, 100, 100)).toBe("hsl(0, 100%, 50%)");
  expect(hsvToCss(50, 100, 100)).toBe("hsl(180, 100%, 50%)");
  // Level scales lightness so a dim bulb reads as dim.
  expect(hsvToCss(0, 100, 40)).toBe("hsl(0, 100%, 20%)");
});

it("maps colour temperature to warm and cool", () => {
  expect(kelvinToCss(2000)).toMatch(/^#/);
  expect(kelvinToCss(6500)).toMatch(/^#/);
  expect(kelvinToCss(2000)).not.toBe(kelvinToCss(6500));
});

it("derives each of the four failure states", () => {
  const d = device({ switch: "on" });
  expect(deviceIconState(d, "unconfigured").kind).toBe("unconfigured");
  expect(deviceIconState(d, "unauthorized").kind).toBe("unauthorized");
  expect(deviceIconState(d, "offline").kind).toBe("offline");
  // Online but the hub has no such device: a rename or deletion, not a network fault.
  expect(deviceIconState(undefined, "online").kind).toBe("missing");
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
  expect(bulb.color).toBe("hsl(180, 100%, 50%)");

  const lock = deviceIconState(device({ lock: "locked" }, ["Lock"]), "online");
  expect(lock.on).toBe(false);
  expect(lock.text).toBe("Locked");
});

it("formats a chosen attribute with the requested precision", () => {
  const sensor = device({ temperature: 71.53 }, ["TemperatureMeasurement"]);
  expect(deviceIconState(sensor, "online", { attribute: "temperature", decimals: 1 }).text).toBe("71.5");
  expect(deviceIconState(sensor, "online", { attribute: "temperature" }).text).toBe("72");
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
      // Distinct markup isn't enough on a physical key: the background swatch
      // itself must differ, or two states read as identical at a glance.
      expect(backgroundFill(svgA), `${nameA} vs ${nameB} background fill`).not.toBe(backgroundFill(svgB));
    }
  }

  // Each error state also carries a distinguishing marker (badge text or offline slash).
  expect(unconfigured).toContain("SETUP");
  expect(unauthorized).toContain("AUTH");
  expect(missing).toContain(">?<");
  expect(offline).toContain("<line");
  expect(ok).not.toContain("<line");
});

it("hsvToCss and kelvinToCss hold at their boundaries", () => {
  expect(hsvToCss(100, 0, 0)).toBe("hsl(360, 0%, 0%)");
  expect(hsvToCss(100, 100, 100)).toBe("hsl(360, 100%, 50%)");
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

it("clamps negative decimals instead of throwing", () => {
  const sensor: Device = {
    id: "1", name: "D", label: "L",
    capabilities: ["TemperatureMeasurement"], commands: [],
    attributes: { temperature: 71.6 },
  };
  expect(deviceIconState(sensor, "online", { attribute: "temperature", decimals: -1 }).text).toBe("72");
});
