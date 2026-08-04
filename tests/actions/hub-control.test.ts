import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { HubControl } from "../../src/actions/hub-control";
import { hub } from "../../src/hubitat/hub";
import { HSM_STATES } from "../../src/hubitat/target";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

// The target rules themselves (options/validate/looksStale/activate) are tested
// directly in tests/hubitat/target.test.ts. What is left here is the wiring:
// that HubControl reaches those rules from the press, render, and PI paths.

// --- Pressing the key: three distinct endpoints, no cross-contamination. ---

function fakeAction(id: string) {
  return {
    id,
    setImage: vi.fn(async () => {}),
    showAlert: vi.fn(async () => {}),
    showOk: vi.fn(async () => {}),
  };
}

const SCENE_DEVICE = {
  id: "9",
  name: "Scene Activator",
  label: "Movie Night",
  capabilities: ["Switch", "Actuator"],
  commands: [{ command: "on" }],
  attributes: [{ name: "switch", currentValue: "off" }],
};

let fake: FakeHub | undefined;
afterEach(async () => {
  hub.dispose();
  await fake?.close();
  fake = undefined;
});

it("pressing a mode target hits /modes/{id} only", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-mode");
  const settings = { target: "mode" as const, value: "2" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/modes/2"))).toBe(true);
  expect(fake.requests.some((r) => r.includes("/hsm/"))).toBe(false);
  // "/devices/all" is the initial device-list fetch from configure(); no
  // per-device command path should appear.
  expect(fake.requests.some((r) => /\/devices\/(?!all)/.test(r))).toBe(false);
  expect(action.showOk).toHaveBeenCalledTimes(1);
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("pressing an hsm target hits /hsm/{state} only", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-hsm");
  const settings = { target: "hsm" as const, value: "armAway" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/hsm/armAway"))).toBe(true);
  expect(fake.requests.some((r) => r.includes("/modes/"))).toBe(false);
  expect(fake.requests.some((r) => /\/devices\/(?!all)/.test(r))).toBe(false);
  expect(action.showOk).toHaveBeenCalledTimes(1);
});

it("pressing a scene target sends the device's on command only", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-scene");
  const settings = { target: "scene" as const, value: "9" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/devices/9/on"))).toBe(true);
  expect(fake.requests.some((r) => r.includes("/modes/"))).toBe(false);
  expect(fake.requests.some((r) => r.includes("/hsm/"))).toBe(false);
  expect(action.showOk).toHaveBeenCalledTimes(1);
});

it("alerts instead of sending anything when target or value is missing", async () => {
  const control = new HubControl();
  const action = fakeAction("ctx-empty");

  await control.onKeyUp({ action, payload: { settings: {} } } as never);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();

  await control.onKeyUp({ action, payload: { settings: { target: "mode" } } } as never);
  expect(action.showAlert).toHaveBeenCalledTimes(2);
});

it("guards against an unknown/removed mode id: alerts without ever contacting the hub", async () => {
  // The fake hub's fixture modes are ids "1" and "2" (see fake-hub.ts); a
  // value that matches neither must be rejected client-side, not forwarded
  // and left to the hub to reject.
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-stale-mode");
  const settings = { target: "mode" as const, value: "does-not-exist" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  // Validating membership reads /modes (harmless, same list the PI already
  // fetched); the write endpoint for the bogus id must never be hit.
  expect(fake.requests.some((r) => r.includes("/modes/does-not-exist"))).toBe(false);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

it("CRITICAL regression: a value left over from switching target away from Mode must not actuate a device", async () => {
  // Reproduces the exact scenario from review: key configured as Mode ->
  // "Day" (value "2"), Control switched to Scene without picking a new "Set
  // To" yet, then pressed. If onKeyUp trusted `value` just because it and
  // `target` were both non-empty, this would fire hub.send("2", "on") and
  // silently turn on whatever device id "2" happens to be (a real, unrelated
  // device: SAMPLE_DEVICES' id "2" is the front door lock).
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-stale-switch");
  // Settings as they'd be mid-edit: target already switched to "scene", but
  // value is still "2" from when target was "mode".
  const settings = { target: "scene" as const, value: "2" };
  const requestsBefore = fake.requests.length;

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.length).toBe(requestsBefore); // no request reached the hub at all
  expect(fake.requests.some((r) => r.includes("/devices/2"))).toBe(false);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

it("lets a scene value through while the device store is still loading (status \"connecting\"), leaving the hub as the authority", async () => {
  // Right after configure() returns, status is synchronously "connecting"
  // and the device store is still empty (populated only once the first
  // refresh() resolves). A scene guard that rejected every id in that
  // window would break a correctly-configured key purely on timing — worse
  // than the pre-guard behaviour, which sent it straight through.
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  const configuring = hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.status).toBe("connecting");

  const control = new HubControl();
  const action = fakeAction("ctx-connecting-scene");
  const settings = { target: "scene" as const, value: "9" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/devices/9/on"))).toBe(true);
  expect(action.showAlert).not.toHaveBeenCalled();

  await configuring;
  await vi.waitFor(() => expect(hub.status).toBe("online"));
});

it("alerts when the hub rejects the access token (unauthorized)", async () => {
  fake = await startFakeHub({ token: "real-token" });
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong-token" });
  await vi.waitFor(() => expect(hub.status).toBe("unauthorized"));

  const control = new HubControl();
  const action = fakeAction("ctx-unauth");
  const settings = { target: "hsm" as const, value: "disarm" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

// --- Icon: a stale hsm/scene value must not render as fully configured
// ("ok", green) — pressing it is the only way to find out today for mode,
// but hsm/scene can be caught for free since both checks are synchronous.

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

it("renders the missing badge for an hsm value that isn't one of HSM_STATES", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-icon-hsm");
  control.onWillAppear({
    action,
    payload: { settings: { target: "hsm", value: "not-a-real-state" } },
  } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain(">?<");
});

it("renders the missing badge for a scene value that isn't a real scene device, once the store has loaded", async () => {
  fake = await startFakeHub(); // SAMPLE_DEVICES id "2" is a lock, not a scene
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-icon-scene");
  control.onWillAppear({ action, payload: { settings: { target: "scene", value: "2" } } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain(">?<");
});

it("does not flag a scene value as missing while the device store is still loading", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  const configuring = hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.status).toBe("connecting");

  const control = new HubControl();
  const action = fakeAction("ctx-icon-connecting");
  control.onWillAppear({ action, payload: { settings: { target: "scene", value: "9" } } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).not.toContain(">?<");

  await configuring;
  await vi.waitFor(() => expect(hub.status).toBe("online"));
});

// --- onSendToPlugin: the PI's mode/hsm/scene payload, distinct and correct.
// Proves all three option lists are fetched and kept apart; the contents of
// each are target.test.ts' business.

it("getTargets replies with distinct mode/hsm/scene option lists, scene filtered to actual scene devices", async () => {
  fake = await startFakeHub();
  // "2" (lock) must NOT show up under scene; "9" (Scene Activator) must.
  fake.setDevices([
    { id: "2", name: "Generic Z-Wave Lock", label: "Front Door", capabilities: ["Lock"], commands: [{ command: "lock" }], attributes: [] },
    SCENE_DEVICE,
  ]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const control = new HubControl();

  await control.onSendToPlugin({
    action: { getSettings: async () => ({}) },
    payload: { event: "getTargets" },
  } as never);

  expect(sendToPI).toHaveBeenCalledTimes(1);
  const payload = sendToPI.mock.calls[0][0] as {
    event: string;
    status: string;
    mode: Array<{ value: string; label: string }>;
    hsm: typeof HSM_STATES;
    scene: Array<{ value: string; label: string }>;
  };
  expect(payload.event).toBe("targets");
  expect(payload.status).toBe("online");
  expect(payload.mode).toEqual([
    { value: "1", label: "Day" },
    { value: "2", label: "Night" },
  ]);
  expect(payload.hsm).toBe(HSM_STATES);
  expect(payload.scene).toEqual([{ value: "9", label: "Movie Night" }]);

  sendToPI.mockRestore();
});

// Stream Deck delivers a panel's own setSettings to the plugin only, never
// back to the panel. So changing "Control" reaches the panel again solely as
// this push — without it the "Set To" list keeps showing the old target's
// options, and its own target-switch handling never runs.
it("pushes the option lists and the new settings when the panel changes a setting", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const control = new HubControl();

  control.onDidReceiveSettings({
    action: { id: "ctx", setImage: async () => {} },
    payload: { settings: { target: "scene" } },
  } as never);

  await vi.waitFor(() => expect(sendToPI).toHaveBeenCalledTimes(1));
  const payload = sendToPI.mock.calls[0][0] as { settings: { target: string }; scene: unknown[] };
  expect(payload.settings).toEqual({ target: "scene" });
  expect(payload.scene).toEqual([{ value: "9", label: "Movie Night" }]);

  sendToPI.mockRestore();
});

it("ignores a sendToPlugin message that isn't getTargets", async () => {
  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const control = new HubControl();

  await control.onSendToPlugin({ payload: { event: "somethingElse" } } as never);

  expect(sendToPI).not.toHaveBeenCalled();
  sendToPI.mockRestore();
});

// --- Lifecycle: hub status subscription released on willDisappear (no leak). ---

it("stops redrawing after onWillDisappear (hub status subscription is released)", async () => {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-lifecycle");
  const settings = { target: "hsm" as const, value: "disarm" };

  control.onWillAppear({ action, payload: { settings } } as never);
  const callsAfterAppear = action.setImage.mock.calls.length;
  expect(callsAfterAppear).toBeGreaterThan(0);

  control.onWillDisappear({ action } as never);

  await fake.close();
  await vi.waitFor(() => expect(hub.status).toBe("offline"), { timeout: 5000 });
  // Give the (now-unsubscribed) status listener a moment to have redrawn if
  // it were still wired up.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(action.setImage.mock.calls.length).toBe(callsAfterAppear);
  errorLog.mockRestore();
  fake = undefined; // already closed above
}, 10000);
