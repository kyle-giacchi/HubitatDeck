import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { resolvePress, DeviceControl } from "../../src/actions/device-control";
import { hub } from "../../src/hubitat/hub";
import type { Device } from "../../src/hubitat/types";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

function device(capabilities: string[], commands: string[], attributes: Device["attributes"] = {}): Device {
  return { id: "1", name: "D", label: "L", room: "", capabilities, commands, attributes };
}

const dimmer = (attributes: Device["attributes"]) =>
  device(["Switch", "SwitchLevel"], ["on", "off", "setLevel"], attributes);

it("toggles based on live state", () => {
  const settings = { deviceId: "1", tapBehavior: "toggle" as const };
  expect(resolvePress(dimmer({ switch: "on" }), settings)).toEqual({ command: "off" });
  expect(resolvePress(dimmer({ switch: "off" }), settings)).toEqual({ command: "on" });
});

it("sends the configured command and value in set mode", () => {
  const press = resolvePress(dimmer({ switch: "on", level: 10 }), {
    deviceId: "1",
    tapBehavior: "set",
    command: "setLevel",
    value: 75,
  });
  expect(press).toEqual({ command: "setLevel", value: 75 });
});

it("steps through cycle values from the current level", () => {
  const settings = {
    deviceId: "1",
    tapBehavior: "cycle" as const,
    command: "setLevel",
    cycleValues: "25, 50, 100",
  };
  expect(resolvePress(dimmer({ switch: "on", level: 25 }), settings)).toEqual({ command: "setLevel", value: 50 });
  expect(resolvePress(dimmer({ switch: "on", level: 100 }), settings)).toEqual({ command: "setLevel", value: 25 });
});

it("clamps a level above 100 and below 0", () => {
  const settings = { deviceId: "1", tapBehavior: "set" as const, command: "setLevel" };
  expect(resolvePress(dimmer({}), { ...settings, value: 250 })).toEqual({ command: "setLevel", value: 100 });
  expect(resolvePress(dimmer({}), { ...settings, value: -20 })).toEqual({ command: "setLevel", value: 0 });
});

it("returns undefined when unconfigured or the device is gone", () => {
  expect(resolvePress(undefined, { deviceId: "1", tapBehavior: "toggle" })).toBeUndefined();
  // Explicit "set" mode with no command chosen still has nothing to send.
  expect(resolvePress(dimmer({}), { tapBehavior: "set" })).toBeUndefined();
  // A sensor has nothing to toggle.
  expect(
    resolvePress(device(["TemperatureMeasurement"], []), { deviceId: "1", tapBehavior: "toggle" }),
  ).toBeUndefined();
});

it("sends nothing at all in \"none\" mode, whatever command is still saved", () => {
  // The read-only key this action absorbed from Device Status. A command left
  // over from an earlier configuration must not resurrect the press — "none"
  // is checked before `command` is even read.
  expect(resolvePress(dimmer({ switch: "on" }), { deviceId: "1", tapBehavior: "none" })).toBeUndefined();
  expect(
    resolvePress(dimmer({ switch: "on" }), { deviceId: "1", tapBehavior: "none", command: "setLevel", value: 50 }),
  ).toBeUndefined();
});

it("stays silent on a tap with nothing to send, but still alerts on a long press", async () => {
  // A thermometer key is a valid configuration now that one action does both
  // jobs, so its tap must not flash the alert on every press. A long press is
  // only ever set on purpose, so its failure is still worth reporting — that
  // case is covered by the long-press test below.
  const control = new DeviceControl();
  const action = fakeAction("ctx-none");
  const settings = { deviceId: "1", tapBehavior: "none" as const };

  control.onKeyDown({ action, payload: { settings } } as never);
  control.onKeyUp({ action, payload: { settings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(action.showAlert).not.toHaveBeenCalled();
  expect(action.showOk).not.toHaveBeenCalled();
});

it("defaults to toggle when tapBehavior is unset, matching the property inspector's default", () => {
  // A completely unconfigured settings object must resolve the same way the
  // PI's own default ("toggle") does, not silently fall back to "set" with
  // no command (which would alert on every press of a fresh key).
  expect(resolvePress(dimmer({ switch: "off" }), {})).toEqual({ command: "on" });
});

it("resolves the synthetic \"toggle\" command chosen explicitly in set mode to a real hub command", () => {
  // commandsFor() offers "toggle" as a selectable command for any Switch/Lock
  // device; base.ts is explicit that it is never a real Hubitat command, so
  // it must not reach the hub literally.
  const settings = { deviceId: "1", tapBehavior: "set" as const, command: "toggle" };
  expect(resolvePress(dimmer({ switch: "on" }), settings)).toEqual({ command: "off" });
  expect(resolvePress(dimmer({ switch: "off" }), settings)).toEqual({ command: "on" });
});

it("cycles based on the attribute matching the configured command, not always level", () => {
  const shade = device(["WindowShade"], ["open", "close", "setPosition"], { level: 25, position: 50 });
  const settings = {
    deviceId: "1",
    tapBehavior: "cycle" as const,
    command: "setPosition",
    cycleValues: "25, 50, 100",
  };
  // Reading "level" (25) would advance to 50; reading "position" (50, the
  // attribute setPosition actually controls) advances to 100 instead.
  expect(resolvePress(shade, settings)).toEqual({ command: "setPosition", value: 100 });
});

it("cycles to the first configured value when the device reports no level at all", () => {
  const settings = {
    deviceId: "1",
    tapBehavior: "cycle" as const,
    command: "setLevel",
    cycleValues: "25, 50, 100",
  };
  // No "level" attribute at all -> current is NaN -> treated as "no current value".
  expect(resolvePress(dimmer({ switch: "on" }), settings)).toEqual({ command: "setLevel", value: 25 });
});

it("resends the current value unchanged (no-op) when cycle has no configured values", () => {
  const settings = {
    deviceId: "1",
    tapBehavior: "cycle" as const,
    command: "setLevel",
    // cycleValues omitted entirely.
  };
  // nextCycleValue([], current) returns current unchanged; level 25 in, 25 out.
  expect(resolvePress(dimmer({ switch: "on", level: 25 }), settings)).toEqual({
    command: "setLevel",
    value: 25,
  });
});

it("ignores unparsable and blank entries in a malformed cycleValues string", () => {
  const settings = {
    deviceId: "1",
    tapBehavior: "cycle" as const,
    command: "setLevel",
    cycleValues: "abc, , 50, xyz",
  };
  // A naive parse treats the blank entry as Number("") === 0, adding a
  // phantom "0" cycle target. With current level below 0, an unfiltered
  // parse would pick that phantom 0 as "next" (0 > -5); properly dropping
  // the blank entry leaves only 50, the one real configured value.
  expect(resolvePress(dimmer({ switch: "on", level: -5 }), settings)).toEqual({
    command: "setLevel",
    value: 50,
  });
});

it("rejects a command the device does not actually support", () => {
  const settings = { deviceId: "1", tapBehavior: "set" as const, command: "setColor" };
  expect(resolvePress(dimmer({}), settings)).toBeUndefined();
});

it("rejects toggle for a device with neither Switch nor Lock", () => {
  const sensor = device(["TemperatureMeasurement"], []);
  expect(resolvePress(sensor, { deviceId: "1", tapBehavior: "toggle" })).toBeUndefined();
});

// --- Lifecycle: proving no leaked subscription or timer after onWillDisappear. ---
// DeviceControl talks to the Stream Deck only through `ev.action`, so a
// minimal duck-typed fake stands in for the real SDK objects; the singleton
// `hub` is the real hub, pointed at a real fake HTTP+socket server.

function fakeAction(id: string) {
  return {
    id,
    setImage: vi.fn(async (_image: string) => {}),
    getSettings: vi.fn(async () => ({})),
    showAlert: vi.fn(async () => {}),
    showOk: vi.fn(async () => {}),
  };
}

let fake: FakeHub | undefined;
afterEach(async () => {
  hub.dispose();
  vi.useRealTimers();
  await fake?.close();
  fake = undefined;
});

it("stops redrawing after onWillDisappear (store subscription is released)", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new DeviceControl();
  const action = fakeAction("ctx-1");
  const settings = { deviceId: "1", tapBehavior: "toggle" as const };

  control.onWillAppear({ action, payload: { settings } } as never);
  const callsAfterAppear = action.setImage.mock.calls.length;
  expect(callsAfterAppear).toBeGreaterThan(0);

  fake.emit({ source: "DEVICE", name: "switch", value: "on", deviceId: "1" });
  await vi.waitFor(() => expect(action.setImage.mock.calls.length).toBeGreaterThan(callsAfterAppear));
  const callsBeforeDisappear = action.setImage.mock.calls.length;

  control.onWillDisappear({ action } as never);

  fake.emit({ source: "DEVICE", name: "switch", value: "off", deviceId: "1" });
  // Give the (now-unsubscribed) socket a moment to have delivered the event
  // if it were still wired up.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(action.setImage.mock.calls.length).toBe(callsBeforeDisappear);
});

it("cancels a pending long-press timer on onWillDisappear (no leaked timer)", () => {
  vi.useFakeTimers();
  const control = new DeviceControl();
  const action = fakeAction("ctx-2");
  const settings = { deviceId: "1", tapBehavior: "toggle" as const };

  control.onKeyDown({ action, payload: { settings } } as never);
  control.onWillDisappear({ action } as never);

  // If the timer were still alive, advancing past the long-press threshold
  // would invoke #press -> showAlert (no device configured against the real
  // hub, which is unconfigured here) or hub.send. Either way showAlert would
  // eventually be called from onLongPress; it must not be, because the
  // timer was cancelled, not just forgotten.
  vi.advanceTimersByTime(5_000);
  expect(action.showAlert).not.toHaveBeenCalled();
});

// --- Long press wiring: same guarded resolution as tap, not a raw pass-through. ---
// createPressTimer's threshold is fixed (500ms, not overridable from
// onKeyDown), so these wait past it with the real clock rather than faking
// timers — faking timers here would also have to fake the real localhost
// fetch() round trip to the fake hub, which is not worth the complexity.

it("long press: shares resolvePress's guard (commandsFor, clamp, synthetic toggle) instead of posting unchecked", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new DeviceControl();
  const action = fakeAction("ctx-3");

  // 1. A supported command with an out-of-range value is clamped, same as tap mode.
  const clampSettings = {
    deviceId: "1",
    tapBehavior: "toggle" as const,
    longPressCommand: "setLevel",
    longPressValue: 250,
  };
  control.onKeyDown({ action, payload: { settings: clampSettings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 550));
  control.onKeyUp({ action, payload: { settings: clampSettings } } as never);
  await vi.waitFor(() =>
    expect(fake!.requests.some((r) => r.includes("/devices/1/setLevel/100"))).toBe(true),
  );
  expect(action.showAlert).not.toHaveBeenCalled();

  // 2. A command the device does not actually support is rejected, same as tap mode.
  const rejectSettings = { deviceId: "1", tapBehavior: "toggle" as const, longPressCommand: "setColor" };
  control.onKeyDown({ action, payload: { settings: rejectSettings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 550));
  control.onKeyUp({ action, payload: { settings: rejectSettings } } as never);
  await vi.waitFor(() => expect(action.showAlert).toHaveBeenCalledTimes(1));

  // 3. The synthetic "toggle" command resolves to a real hub command, never the literal string "toggle".
  const toggleSettings = { deviceId: "1", tapBehavior: "toggle" as const, longPressCommand: "toggle" };
  control.onKeyDown({ action, payload: { settings: toggleSettings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 550));
  control.onKeyUp({ action, payload: { settings: toggleSettings } } as never);
  await vi.waitFor(() =>
    expect(fake!.requests.some((r) => r.includes("/devices/1/on") || r.includes("/devices/1/off"))).toBe(
      true,
    ),
  );
  expect(fake!.requests.some((r) => r.includes("/devices/1/toggle"))).toBe(false);
});

it("long press: with no longPressCommand, holding the key taps", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new DeviceControl();
  const action = fakeAction("ctx-4");
  const settings = { deviceId: "1", tapBehavior: "toggle" as const }; // no longPressCommand at all

  control.onKeyDown({ action, payload: { settings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 550));
  control.onKeyUp({ action, payload: { settings } } as never);

  await vi.waitFor(() => expect(fake!.requests.some((r) => r.includes("/devices/1/on"))).toBe(true));
  expect(fake.requests.filter((r) => r.includes("/devices/1/")).length).toBe(1); // once, not again on release
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("clamps every ranged command, not just the percentage ones", () => {
  // setColorTemperature used to fall outside the clamp list entirely, so a
  // hand-typed 50000 went to the hub verbatim. One table now drives both the
  // panel's hint and this guard.
  const bulb = device(["Switch", "ColorTemperature"], ["on", "off", "setColorTemperature"]);
  const settings = { deviceId: "1", tapBehavior: "set" as const, command: "setColorTemperature" };
  expect(resolvePress(bulb, { ...settings, value: 50000 })).toEqual({
    command: "setColorTemperature",
    value: 6500,
  });
  expect(resolvePress(bulb, { ...settings, value: 100 })).toEqual({
    command: "setColorTemperature",
    value: 2000,
  });
});

it("clamps the cycle list before picking, and echoes the clamped list to the panel", async () => {
  const settings = {
    tapBehavior: "cycle" as const,
    command: "setColorTemperature",
    cycleValues: "7000, 2700, 6500",
  };
  const bulb = device(["ColorTemperature"], ["setColorTemperature"], { colorTemperature: 6500 });
  expect(resolvePress(bulb, settings)).toEqual({ command: "setColorTemperature", value: 2700 });

  const spy = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockImplementation(async () => {});
  try {
    await new DeviceControl().onSendToPlugin({
      action: { id: "key-1", getSettings: async () => settings, setSettings: async () => {} },
      payload: { event: "getDevices" },
    } as never);
    expect(spy.mock.calls[0][0]).toMatchObject({ cycle: [2700, 6500] });
  } finally {
    spy.mockRestore();
  }
});

it("leaves an unranged command's value alone", () => {
  const stat = device(["ThermostatHeatingSetpoint"], ["setHeatingSetpoint"]);
  const press = resolvePress(stat, {
    deviceId: "1",
    tapBehavior: "set",
    command: "setHeatingSetpoint",
    value: 68,
  });
  expect(press).toEqual({ command: "setHeatingSetpoint", value: 68 });
});

// --- Hub-discovered command metadata reaching the panel. ---

it("pushes grouped commands, then refines the arg once details land", async () => {
  fake = await startFakeHub();
  const pushes: Array<Record<string, unknown>> = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async (payload: unknown) => {
      pushes.push(payload as Record<string, unknown>);
    });

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

    const settings = { deviceId: "4", command: "setThermostatMode" };
    const action = {
      id: "key-1",
      getSettings: async () => settings,
      setSettings: async () => {},
    };

    const control = new DeviceControl();
    await control.onSendToPlugin({ action, payload: { event: "getDevices" } } as never);

    // First push: bulk data only. No details yet, so no enum.
    expect(pushes[0].commands).toContainEqual({
      value: "setThermostatMode",
      label: "Set Thermostat Mode",
      group: "Common",
    });
    expect(pushes[0].arg).toBeNull();

    // Second push, once /devices/4/commands + /devices/4 have landed.
    await vi.waitFor(() => expect(pushes.length).toBeGreaterThan(1));
    expect(pushes[pushes.length - 1].arg).toEqual({ values: ["heat", "cool", "auto", "off"] });

    // And no third: the refine must not schedule another refine.
    const settled = pushes.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pushes.length).toBe(settled);
  } finally {
    spy.mockRestore();
  }
});

it("does not loop forever when the hub refuses the details fetch", async () => {
  fake = await startFakeHub();
  const pushes: unknown[] = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async (payload: unknown) => {
      pushes.push(payload);
    });

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
    fake.setErrorStatus(500);

    const control = new DeviceControl();
    await control.onSendToPlugin({
      action: {
        id: "key-1",
        getSettings: async () => ({ deviceId: "4", command: "setThermostatMode" }),
        setSettings: async () => {},
      },
      payload: { event: "getDevices" },
    } as never);

    // A failed fetch caches as null, which cachedDeviceDetails reports the same
    // way as "never fetched" — without the refine guard this would never settle.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(pushes.length).toBe(2);
  } finally {
    spy.mockRestore();
  }
});

it("clears a saved value the device's enum no longer allows", async () => {
  fake = await startFakeHub();
  const written: Array<Record<string, unknown>> = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async () => {});

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
    await hub.deviceDetails("4"); // warm the cache so the first push is the refined one

    const control = new DeviceControl();
    await control.onSendToPlugin({
      action: {
        id: "key-1",
        getSettings: async () => ({
          deviceId: "4",
          command: "setThermostatMode",
          value: "eco", // not one of heat/cool/auto/off
        }),
        setSettings: async (s: Record<string, unknown>) => {
          written.push(s);
        },
      },
      payload: { event: "getDevices" },
    } as never);

    expect(written.at(-1)?.value).toBeUndefined();
    // A value the enum does allow must survive untouched.
    written.length = 0;
    await control.onSendToPlugin({
      action: {
        id: "key-2",
        getSettings: async () => ({ deviceId: "4", command: "setThermostatMode", value: "cool" }),
        setSettings: async (s: Record<string, unknown>) => {
          written.push(s);
        },
      },
      payload: { event: "getDevices" },
    } as never);
    expect(written).toHaveLength(0);
  } finally {
    spy.mockRestore();
  }
});

it("pushes the default press command for the panel's On Press preselection", async () => {
  fake = await startFakeHub();
  const pushes: Array<Record<string, unknown>> = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async (payload: unknown) => {
      pushes.push(payload as Record<string, unknown>);
    });

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

    const control = new DeviceControl();
    // Device "1" is a Switch — On Press should preselect the synthetic toggle.
    await control.onSendToPlugin({
      action: { id: "key-1", getSettings: async () => ({ deviceId: "1" }), setSettings: async () => {} },
      payload: { event: "getDevices" },
    } as never);
    expect(pushes[0].defaultCommand).toBe("toggle");

    // No device selected: nothing to default to.
    await control.onSendToPlugin({
      action: { id: "key-2", getSettings: async () => ({}), setSettings: async () => {} },
      payload: { event: "getDevices" },
    } as never);
    expect(pushes[pushes.length - 1].defaultCommand).toBeUndefined();
  } finally {
    spy.mockRestore();
  }
});

it("pushes no arg for a command the new device does not have", async () => {
  fake = await startFakeHub();
  const pushes: Array<Record<string, unknown>> = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async (payload: unknown) => {
      pushes.push(payload as Record<string, unknown>);
    });

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

    const control = new DeviceControl();
    await control.onSendToPlugin({
      action: {
        id: "key-1",
        // A lock carrying a dimmer's saved command: the command is pruned, so
        // the arg must go with it rather than leaving a 0-100 Value box behind.
        getSettings: async () => ({ deviceId: "2", command: "setLevel" }),
        setSettings: async () => {},
      },
      payload: { event: "getDevices" },
    } as never);

    expect(pushes[0].arg).toBeNull();
    expect((pushes[0].settings as Record<string, unknown>).command).toBeUndefined();
  } finally {
    spy.mockRestore();
  }
});

const bulb = (attributes: Device["attributes"] = {}) =>
  device(["Switch", "ColorControl"], ["on", "off", "setColor"], attributes);

it("sends setColor the hue/saturation/level map behind the swatch's hex", () => {
  expect(
    resolvePress(bulb(), { deviceId: "1", tapBehavior: "set", command: "setColor", value: "#ff0000" }),
  ).toEqual({ command: "setColor", value: '{"hue":0,"saturation":100,"level":100}' });
});

it("passes a setColor value that is not a hex colour through untouched", () => {
  // The hub rejects what it cannot read, and logs why — better than a key that
  // silently sends nothing.
  const settings = { deviceId: "1", tapBehavior: "set" as const, command: "setColor", value: "puce" };
  expect(resolvePress(bulb(), settings)).toEqual({ command: "setColor", value: "puce" });
});

it("migrates a hand-typed setColor map to the hex the picker speaks, once", async () => {
  fake = await startFakeHub();
  const written: Array<Record<string, unknown>> = [];
  const pushes: Array<Record<string, unknown>> = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async (payload: unknown) => {
      pushes.push(payload as Record<string, unknown>);
    });

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

    const control = new DeviceControl();
    // Device "5" is the RGBW light. Hue 300 is the likely typo — degrees on a
    // 0-100 scale — and clamps to 100 rather than disqualifying the whole map.
    // 100 is the top of the hue wheel, so it lands back on red.
    await control.onSendToPlugin({
      action: {
        id: "key-1",
        getSettings: async () => ({
          deviceId: "5",
          command: "setColor",
          value: '{"hue":0,"saturation":100,"level":100}',
          longPressCommand: "setColor",
          longPressValue: '{"hue":300}',
        }),
        setSettings: async (s: unknown) => {
          written.push(s as Record<string, unknown>);
        },
      },
      payload: { event: "getDevices" },
    } as never);

    expect(written).toHaveLength(1);
    expect(written[0].value).toBe("#ff0000");
    expect(written[0].longPressValue).toBe("#ff0000");

    // Already migrated: nothing left that parses as a map, so no second write.
    written.length = 0;
    await control.onSendToPlugin({
      action: {
        id: "key-2",
        getSettings: async () => ({ deviceId: "5", command: "setColor", value: "#ff0000" }),
        setSettings: async (s: unknown) => {
          written.push(s as Record<string, unknown>);
        },
      },
      payload: { event: "getDevices" },
    } as never);
    expect(written).toHaveLength(0);
  } finally {
    spy.mockRestore();
  }
});

it("seeds the picker from the bulb's colour, but not in colour-temperature mode", async () => {
  fake = await startFakeHub();
  const pushes: Array<Record<string, unknown>> = [];
  const spy = vi
    .spyOn(streamDeck.ui, "sendToPropertyInspector")
    .mockImplementation(async (payload: unknown) => {
      pushes.push(payload as Record<string, unknown>);
    });

  try {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

    const control = new DeviceControl();
    const ask = async (id: string) =>
      control.onSendToPlugin({
        action: { id, getSettings: async () => ({ deviceId: "5" }), setSettings: async () => {} },
        payload: { event: "getDevices" },
      } as never);

    await ask("key-1");
    expect(pushes[0].colorSeed).toBe("#ff0000");

    // hue/saturation stay behind after a switch to CT and would seed the
    // swatch with a colour the bulb is no longer showing. The socket has to be
    // up first — emit() broadcasts to whoever is connected and drops the rest.
    await vi.waitFor(() => expect(hub.status).toBe("online"));
    fake.emit({ source: "DEVICE", deviceId: "5", name: "colorMode", value: "CT" });
    await vi.waitFor(() => expect(hub.device("5")?.attributes.colorMode).toBe("CT"));
    await ask("key-2");
    expect(pushes[pushes.length - 1].colorSeed).toBeUndefined();
  } finally {
    spy.mockRestore();
  }
});

it("never turns a blank value or an empty cycle list into 0", () => {
  const dimmer: Device = {
    id: "1",
    name: "Dimmer",
    label: "Dimmer",
    room: "",
    capabilities: ["Switch", "SwitchLevel"],
    commands: ["setLevel"],
    attributes: {},
  };
  expect(resolvePress(dimmer, { tapBehavior: "set", command: "setLevel", value: "" })?.value).toBe("");
  expect(resolvePress(dimmer, { tapBehavior: "cycle", command: "setLevel", cycleValues: "" })).toBeUndefined();
});

it("hold-only key (On Press: Nothing): a tap sends nothing, a hold sends the long-press command", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new DeviceControl();
  const action = fakeAction("ctx-hold-only");
  const settings = { deviceId: "2", tapBehavior: "none" as const, longPressCommand: "unlock" };
  const sends = () => fake!.requests.filter((r) => r.includes("/devices/2/unlock")).length;

  control.onKeyDown({ action, payload: { settings } } as never);
  control.onKeyUp({ action, payload: { settings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(sends()).toBe(0);

  control.onKeyDown({ action, payload: { settings } } as never);
  await new Promise((resolve) => setTimeout(resolve, 550));
  control.onKeyUp({ action, payload: { settings } } as never);
  await vi.waitFor(() => expect(sends()).toBe(1));
  expect(action.showAlert).not.toHaveBeenCalled();
});

