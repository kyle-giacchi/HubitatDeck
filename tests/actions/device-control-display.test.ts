import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { attributesFor, DeviceControl } from "../../src/actions/device-control";
import { hub } from "../../src/hubitat/hub";
import type { Device } from "../../src/hubitat/types";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

function device(attributes: Device["attributes"]): Device {
  return { id: "1", name: "D", label: "L", room: "", capabilities: [], commands: [], attributes };
}

it("lists the device's attributes in a stable order", () => {
  expect(attributesFor(device({ temperature: 71, battery: 88, humidity: 40 }))).toEqual([
    "battery",
    "humidity",
    "temperature",
  ]);
});

it("returns an empty list for a device with no attributes", () => {
  expect(attributesFor(device({}))).toEqual([]);
});

it("puts styled attributes ahead of unstyled ones from a chatty driver", () => {
  expect(
    attributesFor(device({ zAlertDescrFull: "text", temperature: 71, aCustomField: "x" })),
  ).toEqual(["temperature", "aCustomField", "zAlertDescrFull"]);
});

// --- Rendering through the real action against a real (fake) hub. ---
// DeviceControl talks to the Stream Deck only through `ev.action`, so a
// minimal duck-typed fake stands in for the real SDK objects.

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

function text(svg: string): string {
  // The centre reading, whatever size it ended up at — y="30" is the badge.
  const match = svg.match(/<text [^>]*y="(?!30")[^>]*font-weight="600"[^>]*>([^<]*)</);
  if (!match) throw new Error("no centre text found in svg");
  return match[1];
}

function fakeAction(id: string) {
  return {
    id,
    setImage: vi.fn(async (_image: string) => {}),
    getSettings: vi.fn(async () => ({})),
    setSettings: vi.fn(async () => {}),
  };
}

let fake: FakeHub | undefined;
afterEach(async () => {
  hub.dispose();
  await fake?.close();
  fake = undefined;
});

const SENSOR_DEVICE = {
  id: "1",
  name: "Generic Sensor",
  label: "Sensor",
  capabilities: [],
  commands: [],
  attributes: [
    { name: "temperature", currentValue: 71.55 },
    { name: "mode", currentValue: "Home" },
    { name: "note", currentValue: null },
  ],
};

async function bound(settings: Record<string, unknown>): Promise<string> {
  fake = await startFakeHub();
  fake.setDevices([SENSOR_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const status = new DeviceControl();
  const action = fakeAction("ctx");
  status.onWillAppear({ action, payload: { settings } } as never);

  const lastImage = action.setImage.mock.calls.at(-1)?.[0] as string;
  return decode(lastImage);
}

it("rounds a numeric attribute to 0 decimals when decimals is 0", async () => {
  const svg = await bound({ deviceId: "1", attribute: "temperature", decimals: 0 });
  expect(text(svg)).toBe("72°"); // 71.55 rounds up at 0 decimals, degrees appended
});

it("defaults to 0 decimals when decimals is undefined", async () => {
  const svg = await bound({ deviceId: "1", attribute: "temperature" });
  expect(text(svg)).toBe("72°");
});

it("rounds a numeric attribute up at a non-zero decimals setting", async () => {
  fake = await startFakeHub();
  fake.setDevices([{ ...SENSOR_DEVICE, attributes: [{ name: "temperature", currentValue: 71.571 }] }]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const status = new DeviceControl();
  const action = fakeAction("ctx");
  status.onWillAppear({
    action,
    payload: { settings: { deviceId: "1", attribute: "temperature", decimals: 1 } },
  } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(text(svg)).toBe("71.6°"); // 71.571 rounds up at 1 decimal
});

it("shows a non-numeric attribute value verbatim, decimals ignored", async () => {
  const svg = await bound({ deviceId: "1", attribute: "mode", decimals: 2 });
  expect(text(svg)).toBe("Home");
});

it("shows a placeholder for a null attribute value", async () => {
  const svg = await bound({ deviceId: "1", attribute: "note" });
  expect(text(svg)).toBe("--");
});

it("shows the missing-device badge when the configured device is not in the store", async () => {
  const svg = await bound({ deviceId: "does-not-exist", attribute: "temperature" });
  expect(svg).toContain(">?<");
});

it("shows the unconfigured badge when no device/attribute is chosen", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const status = new DeviceControl();
  const action = fakeAction("ctx");
  status.onWillAppear({ action, payload: { settings: {} } } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain("SETUP");
});

it("shows the auth-rejected badge when the hub is unauthorized", async () => {
  fake = await startFakeHub({ token: "real-token" });
  const status = new DeviceControl();
  const action = fakeAction("ctx");
  status.onWillAppear({
    action,
    payload: { settings: { deviceId: "1", attribute: "temperature" } },
  } as never);

  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong-token" });
  await vi.waitFor(() => expect(hub.status).toBe("unauthorized"));

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain("AUTH");
});

it("shows the offline badge (slash) when the hub cannot be reached", async () => {
  // Closing the fake hub also drops the event socket, which logs its own
  // retry via console.error (see events.ts); stub it to keep output pristine.
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  fake = await startFakeHub();
  fake.setDevices([SENSOR_DEVICE]);
  const status = new DeviceControl();
  const action = fakeAction("ctx");
  status.onWillAppear({
    action,
    payload: { settings: { deviceId: "1", attribute: "temperature" } },
  } as never);

  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  await fake.close();
  await vi.waitFor(
    () => expect(hub.status).toBe("offline"),
    { timeout: 5000 },
  );

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain("<line");
  errorLog.mockRestore();
  fake = undefined; // already closed above
}, 10000);

it("stops redrawing after onWillDisappear (store subscription is released)", async () => {
  fake = await startFakeHub();
  fake.setDevices([SENSOR_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const status = new DeviceControl();
  const action = fakeAction("ctx-1");
  const settings = { deviceId: "1", attribute: "temperature" };

  status.onWillAppear({ action, payload: { settings } } as never);
  const callsAfterAppear = action.setImage.mock.calls.length;
  expect(callsAfterAppear).toBeGreaterThan(0);

  fake.emit({ source: "DEVICE", name: "temperature", value: "80", deviceId: "1" });
  await vi.waitFor(() => expect(action.setImage.mock.calls.length).toBeGreaterThan(callsAfterAppear));
  const callsBeforeDisappear = action.setImage.mock.calls.length;

  status.onWillDisappear({ action } as never);

  fake.emit({ source: "DEVICE", name: "temperature", value: "90", deviceId: "1" });
  // Give the (now-unsubscribed) socket a moment to have delivered the event
  // if it were still wired up.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(action.setImage.mock.calls.length).toBe(callsBeforeDisappear);
});

// Stream Deck delivers a panel's own setSettings to the plugin only, never
// back to the panel. So picking a device reaches the panel again solely as
// this push — without it the Attribute list stays empty forever.
it("pushes the attribute list of the newly picked device to the property inspector", async () => {
  fake = await startFakeHub();
  fake.setDevices([SENSOR_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const status = new DeviceControl();

  status.onDidReceiveSettings({
    action: fakeAction("ctx"),
    payload: { settings: { deviceId: "1" } },
  } as never);

  await vi.waitFor(() => expect(sendToPI).toHaveBeenCalledTimes(1));
  const payload = sendToPI.mock.calls[0][0] as { attributes: Array<{ value: string }> };
  // "temperature" has a styled entry (style.ts), so it sorts ahead of the
  // unstyled "mode"/"note" even though it isn't first alphabetically.
  expect(payload.attributes.map((a) => a.value)).toEqual(["temperature", "mode", "note"]);

  sendToPI.mockRestore();
});

it("clears an attribute the newly picked device does not have, but not on a hub blip", async () => {
  fake = await startFakeHub();
  fake.setDevices([SENSOR_DEVICE]);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const status = new DeviceControl();
  const action = fakeAction("ctx");

  status.onDidReceiveSettings({
    action,
    payload: { settings: { deviceId: "1", attribute: "battery" } },
  } as never);
  await vi.waitFor(() => expect(action.setSettings).toHaveBeenCalledWith({ deviceId: "1" }));

  // A device that is not in the store yet must leave the setting alone. On a
  // second key, because on this one changing deviceId is a device switch and
  // resets it regardless (see DeviceKey) — a hub blip looks like a key whose
  // saved device the store has never heard of, not like a user picking one.
  const blipped = fakeAction("ctx-2");
  status.onDidReceiveSettings({
    action: blipped,
    payload: { settings: { deviceId: "999", attribute: "battery" } },
  } as never);
  await vi.waitFor(() => expect(sendToPI).toHaveBeenCalledTimes(2));
  expect(blipped.setSettings).not.toHaveBeenCalled();

  sendToPI.mockRestore();
});
