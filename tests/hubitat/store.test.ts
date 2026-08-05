import { expect, it, vi } from "vitest";
import { byLabel, DeviceStore } from "../../src/hubitat/store";
import type { Device } from "../../src/hubitat/types";

function device(id: string, attributes: Device["attributes"] = {}): Device {
  return { id, name: "Driver", label: `Device ${id}`, room: "", capabilities: ["Switch"], commands: ["on"], attributes };
}

it("stores and retrieves devices", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1"), device("2")]);
  expect(store.get("1")?.label).toBe("Device 1");
  expect(store.all()).toHaveLength(2);
  expect(store.get("nope")).toBeUndefined();
});

it("applies an event to the matching device only", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { switch: "off" }), device("2", { switch: "off" })]);

  expect(store.applyEvent({ source: "DEVICE", name: "switch", value: "on", deviceId: "1" })).toBe(true);
  expect(store.get("1")?.attributes.switch).toBe("on");
  expect(store.get("2")?.attributes.switch).toBe("off");
});

it("keeps the units an event declared across a re-read of the device list", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { temperature: 21 })]);
  store.applyEvent({
    source: "DEVICE",
    name: "temperature",
    value: "21",
    deviceId: "1",
    unit: "°C",
  });
  expect(store.get("1")?.units?.temperature).toBe("°C");

  // Only the event socket ever states a unit, and the REST list that
  // replaceAll is built from carries none — so a reconnect or a cloud poll
  // would otherwise forget the scale and read the room as freezing again.
  store.replaceAll([device("1", { temperature: 22 }), device("2")]);
  expect(store.get("1")?.units?.temperature).toBe("°C");
  expect(store.get("1")?.attributes.temperature).toBe(22);
  expect(store.get("2")?.units).toBeUndefined();
});

it("coerces numeric attribute values", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { level: 0 })]);
  store.applyEvent({ source: "DEVICE", name: "level", value: "75", deviceId: "1" });
  expect(store.get("1")?.attributes.level).toBe(75);
});

it("ignores events for unknown or absent device ids", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1")]);
  expect(store.applyEvent({ source: "DEVICE", name: "switch", value: "on", deviceId: "99" })).toBe(false);
  expect(store.applyEvent({ source: "LOCATION", name: "mode", value: "Night" })).toBe(false);
});

it("notifies only the subscribers of the changed device", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { switch: "off" }), device("2", { switch: "off" })]);
  const one = vi.fn();
  const two = vi.fn();
  store.subscribe("1", one);
  store.subscribe("2", two);

  store.applyEvent({ source: "DEVICE", name: "switch", value: "on", deviceId: "1" });

  expect(one).toHaveBeenCalledTimes(1);
  expect(one.mock.calls[0][0].attributes.switch).toBe("on");
  expect(two).not.toHaveBeenCalled();
});

it("notifies every subscriber after replaceAll", () => {
  const store = new DeviceStore();
  const listener = vi.fn();
  store.subscribe("1", listener);
  store.replaceAll([device("1")]);
  expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }));
});

it("unsubscribes cleanly and leaves no empty listener sets", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { switch: "off" })]);
  const listener = vi.fn();
  const unsubscribe = store.subscribe("1", listener);

  unsubscribe();
  store.applyEvent({ source: "DEVICE", name: "switch", value: "on", deviceId: "1" });

  expect(listener).not.toHaveBeenCalled();
  expect(store.listenerCount("1")).toBe(0);
  expect(store.hasSubscribers("1")).toBe(false);
});

it("unsubscribing twice or for an unknown device does not throw", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1")]);
  const listener = vi.fn();
  const unsubscribe = store.subscribe("1", listener);

  unsubscribe();
  expect(() => unsubscribe()).not.toThrow();

  const neverSubscribed = store.subscribe("no-such-device", vi.fn());
  expect(() => neverSubscribed()).not.toThrow();
  neverSubscribed();
  expect(() => neverSubscribed()).not.toThrow();
});

it("a throwing listener does not block other subscribers of the same device", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { switch: "off" })]);
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

  const bad = vi.fn(() => {
    throw new Error("boom");
  });
  const good = vi.fn();
  store.subscribe("1", bad);
  store.subscribe("1", good);

  expect(() =>
    store.applyEvent({ source: "DEVICE", name: "switch", value: "on", deviceId: "1" }),
  ).not.toThrow();

  expect(bad).toHaveBeenCalledTimes(1);
  expect(good).toHaveBeenCalledTimes(1);
  errorLog.mockRestore();
});

it("a listener that unsubscribes itself during notification does not stop later listeners", () => {
  const store = new DeviceStore();
  store.replaceAll([device("1", { switch: "off" })]);

  let unsubscribeFirst: () => void;
  const first = vi.fn(() => unsubscribeFirst());
  const second = vi.fn();
  unsubscribeFirst = store.subscribe("1", first);
  store.subscribe("1", second);

  store.applyEvent({ source: "DEVICE", name: "switch", value: "on", deviceId: "1" });

  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
});

// One comparator behind every dropdown in every panel, so they cannot drift.
it("byLabel sorts numerically and ignores case", () => {
  const labels = ["Light 10", "light 2", "Light 1", "Attic", "attic fan"];
  expect(labels.map((label) => ({ label })).sort(byLabel).map((o) => o.label)).toEqual([
    "Attic",
    "attic fan",
    "Light 1",
    "light 2",
    "Light 10",
  ]);
});
