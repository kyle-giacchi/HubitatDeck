import { afterEach, expect, it, vi } from "vitest";
import { hub } from "../../src/hubitat/hub";
import {
  activate,
  HSM_STATES,
  isSceneDevice,
  looksStale,
  options,
  validate,
} from "../../src/hubitat/target";
import type { Device } from "../../src/hubitat/types";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

function device(name: string, capabilities: string[], commands: string[]): Device {
  return { id: "1", name, label: "Movie Night", capabilities, commands, attributes: {} };
}

const SCENE_DEVICE = {
  id: "9",
  name: "Scene Activator",
  label: "Movie Night",
  capabilities: ["Switch", "Actuator"],
  commands: [{ command: "on" }],
  attributes: [{ name: "switch", currentValue: "off" }],
};

const LOCK_DEVICE = {
  id: "2",
  name: "Generic Z-Wave Lock",
  label: "Front Door",
  capabilities: ["Lock"],
  commands: [{ command: "lock" }],
  attributes: [],
};

let fake: FakeHub | undefined;
afterEach(async () => {
  hub.dispose();
  await fake?.close();
  fake = undefined;
});

async function connect(devices: unknown[] = [SCENE_DEVICE, LOCK_DEVICE]): Promise<FakeHub> {
  fake = await startFakeHub();
  fake.setDevices(devices);
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  return fake;
}

// --- Recognising the things a target can point at. ---

it("offers the arm and disarm states hubitat accepts", () => {
  expect(HSM_STATES.map((s) => s.value)).toEqual(["armAway", "armHome", "armNight", "disarm"]);
});

it("recognises a scene activator by driver name", () => {
  expect(isSceneDevice(device("Scene Activator", ["Switch", "Actuator"], ["on"]))).toBe(true);
  expect(isSceneDevice(device("Generic Zigbee Dimmer", ["Switch", "SwitchLevel"], ["on"]))).toBe(
    false,
  );
});

it("does not treat a scene-named device without an on command as a scene", () => {
  expect(isSceneDevice(device("Scene Activator", ["Actuator"], []))).toBe(false);
});

// --- options(): what each target offers the property inspector. ---

it("lists modes by id and name", async () => {
  await connect();
  expect(await options("mode")).toEqual([
    { value: "1", label: "Day" },
    { value: "2", label: "Night" },
  ]);
});

it("lists the hsm states verbatim", async () => {
  expect(await options("hsm")).toBe(HSM_STATES);
});

it("lists only scene devices, sorted by label", async () => {
  await connect([
    LOCK_DEVICE,
    { ...SCENE_DEVICE, id: "8", label: "Zebra Scene" },
    SCENE_DEVICE, // "Movie Night"
  ]);
  expect(await options("scene")).toEqual([
    { value: "9", label: "Movie Night" },
    { value: "8", label: "Zebra Scene" },
  ]);
});

// --- validate(): the guard that stops a value left over from another target. ---

it("accepts a value that belongs to its target and rejects one that doesn't", async () => {
  await connect();

  expect(await validate("hsm", "disarm")).toBe(true);
  expect(await validate("hsm", "2")).toBe(false); // a mode id, not an hsm state

  expect(await validate("mode", "2")).toBe(true);
  expect(await validate("mode", "disarm")).toBe(false);

  expect(await validate("scene", "9")).toBe(true);
  expect(await validate("scene", "2")).toBe(false); // the lock, not a scene
});

it("lets a scene value through while the device store is still loading", async () => {
  fake = await startFakeHub();
  fake.setDevices([SCENE_DEVICE]);
  const configuring = hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.status).toBe("connecting");

  // Nothing is known yet, so rejecting here would refuse a value the hub would
  // have accepted. The hub's own response is the source of truth in this window.
  expect(await validate("scene", "9")).toBe(true);

  await configuring;
  await vi.waitFor(() => expect(hub.status).toBe("online"));
});

// --- looksStale(): the same question, answered without a request. ---

it("flags a stale hsm value synchronously, at any status", () => {
  expect(looksStale("hsm", "not-a-state", "online")).toBe(true);
  expect(looksStale("hsm", "disarm", "online")).toBe(false);
  expect(looksStale("hsm", "not-a-state", "connecting")).toBe(true);
});

it("only flags a stale scene value once the store has loaded", async () => {
  await connect();
  expect(looksStale("scene", "2", "online")).toBe(true); // the lock
  expect(looksStale("scene", "9", "online")).toBe(false);
  // Nothing is known while connecting, so an unknown id must not be flagged.
  expect(looksStale("scene", "2", "connecting")).toBe(false);
});

it("never flags a mode value, because checking one would need a live request", async () => {
  await connect();
  expect(looksStale("mode", "definitely-not-a-mode", "online")).toBe(false);
});

// --- activate(): three targets, three endpoints, no cross-contamination. ---

it("activates each target through its own endpoint", async () => {
  const hubServer = await connect();

  expect(await activate("mode", "2")).toBe(true);
  expect(await activate("hsm", "disarm")).toBe(true);
  expect(await activate("scene", "9")).toBe(true);

  const paths = hubServer.requests.filter((r) => !r.includes("/devices/all"));
  expect(paths.some((r) => r.includes("/modes/2"))).toBe(true);
  expect(paths.some((r) => r.includes("/hsm/disarm"))).toBe(true);
  expect(paths.some((r) => r.includes("/devices/9/on"))).toBe(true);
});

// --- A target string this build does not know: from a profile written by
// another version. Every entry point must answer, not throw. ---

it("fails closed on an unknown target instead of throwing", async () => {
  const unknown = "doorbell" as unknown as Parameters<typeof looksStale>[0];

  expect(looksStale(unknown, "1", "online")).toBe(true);
  expect(await options(unknown)).toEqual([]);
  expect(await validate(unknown, "1")).toBe(false);
  expect(await activate(unknown, "1")).toBe(false);
});
