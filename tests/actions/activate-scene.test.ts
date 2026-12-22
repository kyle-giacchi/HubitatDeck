import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { ActivateScene } from "../../src/actions/activate-scene";
import { hub } from "../../src/hubitat/hub";
import { GLYPHS } from "../../src/render/glyph";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

const SCENE_DEVICE = {
  id: "9",
  name: "Scene Activator",
  label: "Movie Night",
  capabilities: ["Switch", "Actuator"],
  commands: [{ command: "on" }],
  attributes: [{ name: "switch", currentValue: "off" }],
};

function fakeAction(id: string) {
  return {
    id,
    setImage: vi.fn(async (_image: string) => {}),
    showAlert: vi.fn(async () => {}),
    showOk: vi.fn(async () => {}),
  };
}

let fake: FakeHub | undefined;
afterEach(async () => {
  hub.dispose();
  await fake?.close();
  fake = undefined;
});

it("alerts instead of sending anything when no scene is chosen", async () => {
  const scene = new ActivateScene();
  const action = fakeAction("ctx-empty");

  await scene.onKeyUp({ action, payload: { settings: {} } } as never);

  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

it("pressing the key fires the scene's on command only", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const scene = new ActivateScene();
  const action = fakeAction("ctx-scene");

  await scene.onKeyUp({ action, payload: { settings: { deviceId: "9" } } } as never);

  expect(fake.requests.some((r) => r.includes("/devices/9/on"))).toBe(true);
  expect(action.showOk).toHaveBeenCalledTimes(1);
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("alerts instead of firing 'on' at a device that no longer reports it — ADR-0002 staleness guard", async () => {
  fake = await startFakeHub();
  fake.setDevices([{ ...SCENE_DEVICE, commands: [] }]); // reassigned to a driver with no "on"
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const scene = new ActivateScene();
  const action = fakeAction("ctx-stale");

  await scene.onKeyUp({ action, payload: { settings: { deviceId: "9" } } } as never);

  expect(fake.requests.some((r) => r.includes("/devices/9/on"))).toBe(false);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

it("shows the unconfigured badge when no scene is chosen", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const scene = new ActivateScene();
  const action = fakeAction("ctx-unconfigured");
  scene.onWillAppear({ action, payload: { settings: {} } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain("SETUP");
});

it("defaults to the scene glyph rather than the generic Switch icon its capability would otherwise pick", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const scene = new ActivateScene();
  const action = fakeAction("ctx-glyph");
  scene.onWillAppear({ action, payload: { settings: { deviceId: "9" } } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain(GLYPHS.scene);
});

it("shows the missing-device badge when the configured scene is not in the store", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const scene = new ActivateScene();
  const action = fakeAction("ctx-missing");
  scene.onWillAppear({ action, payload: { settings: { deviceId: "does-not-exist" } } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain(">?<");
});

// Stream Deck delivers a panel's own setSettings to the plugin only, never
// back to the panel. So the device list reaches the panel again solely as
// this push.
it("getDevices replies with only scene devices, not the whole store", async () => {
  fake = await startFakeHub();
  // "2" (lock) must NOT show up; "9" (Scene Activator) must.
  fake.setDevices([
    { id: "2", name: "Generic Z-Wave Lock", label: "Front Door", capabilities: ["Lock"], commands: [{ command: "lock" }], attributes: [] },
    SCENE_DEVICE,
  ]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const scene = new ActivateScene();

  await scene.onSendToPlugin({
    action: { getSettings: async () => ({}) },
    payload: { event: "getDevices" },
  } as never);

  expect(sendToPI).toHaveBeenCalledTimes(1);
  const payload = sendToPI.mock.calls[0][0] as {
    event: string;
    devices: Array<{ value: string; label: string }>;
  };
  expect(payload.event).toBe("devices");
  expect(payload.devices).toEqual([{ value: "9", label: "Movie Night", group: "" }]);
  // The Hub line counts the hub, not this panel's list; a local URL has no poll.
  expect(payload).toMatchObject({ deviceCount: 2, cloud: undefined });

  sendToPI.mockRestore();
});

it("stops redrawing after onWillDisappear (store subscription is released)", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const scene = new ActivateScene();
  const action = fakeAction("ctx-lifecycle");
  const settings = { deviceId: "9" };

  scene.onWillAppear({ action, payload: { settings } } as never);
  const callsAfterAppear = action.setImage.mock.calls.length;
  expect(callsAfterAppear).toBeGreaterThan(0);

  fake.emit({ source: "DEVICE", name: "switch", value: "on", deviceId: "9" });
  await vi.waitFor(() => expect(action.setImage.mock.calls.length).toBeGreaterThan(callsAfterAppear));
  const callsBeforeDisappear = action.setImage.mock.calls.length;

  scene.onWillDisappear({ action } as never);

  fake.emit({ source: "DEVICE", name: "switch", value: "off", deviceId: "9" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(action.setImage.mock.calls.length).toBe(callsBeforeDisappear);
});
