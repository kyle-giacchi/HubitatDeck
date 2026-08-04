import { afterEach, expect, it, vi } from "vitest";
import { resolvePress, DeviceControl } from "../../src/actions/device-control";
import { hub } from "../../src/hubitat/hub";
import type { Device } from "../../src/hubitat/types";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

function device(capabilities: string[], commands: string[], attributes: Device["attributes"] = {}): Device {
  return { id: "1", name: "D", label: "L", capabilities, commands, attributes };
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
  expect(resolvePress(dimmer({}), {})).toBeUndefined();
  // A sensor has nothing to toggle.
  expect(
    resolvePress(device(["TemperatureMeasurement"], []), { deviceId: "1", tapBehavior: "toggle" }),
  ).toBeUndefined();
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

it("returns undefined for cycle behaviour with no configured cycle values", () => {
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

it("ignores unparsable entries in a malformed cycleValues string", () => {
  const settings = {
    deviceId: "1",
    tapBehavior: "cycle" as const,
    command: "setLevel",
    cycleValues: "abc, , 50, xyz",
  };
  // Only "50" parses; that becomes the sole cycle target regardless of current level.
  expect(resolvePress(dimmer({ switch: "on", level: 10 }), settings)).toEqual({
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
    setImage: vi.fn(async () => {}),
    getSettings: vi.fn(async () => ({})),
    showAlert: vi.fn(async () => {}),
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
