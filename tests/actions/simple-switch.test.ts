import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { SimpleSwitch } from "../../src/actions/simple-switch";
import { hub } from "../../src/hubitat/hub";
import { GLYPHS } from "../../src/render/glyph";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

const SWITCH_DEVICE = {
  id: "1",
  name: "Generic Zigbee Outlet",
  label: "Lamp",
  capabilities: ["Switch"],
  commands: [{ command: "on" }, { command: "off" }],
  attributes: [{ name: "switch", currentValue: "off" }],
};

const BUTTON_DEVICE = {
  id: "5",
  name: "Sonoff Button Controller",
  label: "Doorbell Button",
  capabilities: ["PushableButton"],
  commands: [{ command: "push" }],
  attributes: [],
};

const SENSOR_DEVICE = {
  id: "8",
  name: "Motion Sensor",
  label: "Hallway Motion",
  capabilities: ["MotionSensor"],
  commands: [],
  attributes: [{ name: "motion", currentValue: "inactive" }],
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

it("alerts instead of sending anything when no device is chosen", async () => {
  const simple = new SimpleSwitch();
  const action = fakeAction("ctx-empty");

  await simple.onKeyUp({ action, payload: { settings: {} } } as never);

  expect(action.showAlert).toHaveBeenCalledTimes(1);
});

it("pressing the key toggles a Switch device", async () => {
  fake = await startFakeHub();
  fake.setDevices([SWITCH_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const simple = new SimpleSwitch();
  const action = fakeAction("ctx-switch");

  await simple.onKeyUp({ action, payload: { settings: { deviceId: "1" } } } as never);

  expect(fake.requests.some((r) => r.includes("/devices/1/on"))).toBe(true);
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("pressing the key pushes a pure button device", async () => {
  fake = await startFakeHub();
  fake.setDevices([BUTTON_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const simple = new SimpleSwitch();
  const action = fakeAction("ctx-button");

  await simple.onKeyUp({ action, payload: { settings: { deviceId: "5" } } } as never);

  expect(fake.requests.some((r) => r.includes("/devices/5/push/1?"))).toBe(true);
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("getDevices replies with only toggleable devices, grouped buttons vs on/off", async () => {
  fake = await startFakeHub();
  fake.setDevices([SWITCH_DEVICE, BUTTON_DEVICE, SENSOR_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const simple = new SimpleSwitch();

  await simple.onSendToPlugin({
    action: { getSettings: async () => ({}) },
    payload: { event: "getDevices" },
  } as never);

  const payload = sendToPI.mock.calls[0][0] as {
    devices: Array<{ value: string; label: string; group: string }>;
  };
  expect(payload.devices).toEqual([
    { value: "5", label: "Doorbell Button", group: "Buttons" },
    { value: "1", label: "Lamp", group: "On / Off" },
  ]);

  sendToPI.mockRestore();
});

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

it("draws the button glyph for a pure button and the switch glyph for a Switch device automatically", async () => {
  fake = await startFakeHub();
  fake.setDevices([SWITCH_DEVICE, BUTTON_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const simple = new SimpleSwitch();

  const buttonAction = fakeAction("ctx-glyph-button");
  simple.onWillAppear({ action: buttonAction, payload: { settings: { deviceId: "5" } } } as never);
  const buttonSvg = decode(buttonAction.setImage.mock.calls.at(-1)?.[0] as string);
  expect(buttonSvg).toContain(GLYPHS.button);

  const switchAction = fakeAction("ctx-glyph-switch");
  simple.onWillAppear({ action: switchAction, payload: { settings: { deviceId: "1" } } } as never);
  const switchSvg = decode(switchAction.setImage.mock.calls.at(-1)?.[0] as string);
  expect(switchSvg).toContain(GLYPHS.switchOff);
});

it("shows the unconfigured badge when no device is chosen", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const simple = new SimpleSwitch();
  const action = fakeAction("ctx-unconfigured");
  simple.onWillAppear({ action, payload: { settings: {} } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain("SETUP");
});
