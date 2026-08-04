import { afterEach, expect, it, vi } from "vitest";
import { HSM_STATES, HubControl, isSceneDevice } from "../../src/actions/hub-control";
import { hub } from "../../src/hubitat/hub";
import type { Device } from "../../src/hubitat/types";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

function device(name: string, capabilities: string[], commands: string[]): Device {
  return { id: "1", name, label: "Movie Night", capabilities, commands, attributes: {} };
}

it("offers the arm and disarm states hubitat accepts", () => {
  expect(HSM_STATES.map((s) => s.value)).toEqual(["armAway", "armHome", "armNight", "disarm"]);
});

it("recognises a scene activator by driver name", () => {
  expect(isSceneDevice(device("Scene Activator", ["Switch", "Actuator"], ["on"]))).toBe(true);
  expect(isSceneDevice(device("Generic Zigbee Dimmer", ["Switch", "SwitchLevel"], ["on"]))).toBe(false);
});

it("does not treat a scene-named device without an on command as a scene", () => {
  expect(isSceneDevice(device("Scene Activator", ["Actuator"], []))).toBe(false);
});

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

it("still forwards an unknown/removed mode id to the hub rather than silently dropping it, and alerts on rejection", async () => {
  // The hub, not the plugin, is the source of truth for whether a mode
  // still exists; a stale key configured against a deleted mode must still
  // attempt the command (proving no client-side existence check masks a
  // real hub error) and surface failure via showAlert.
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  // Simulate the mode having been deleted on the hub: the endpoint now 404s.
  fake.setErrorStatus(404);

  const control = new HubControl();
  const action = fakeAction("ctx-stale-mode");
  const settings = { target: "mode" as const, value: "does-not-exist" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/modes/does-not-exist"))).toBe(true);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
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
