import { afterEach, expect, it, vi } from "vitest";
import { hub, MODES_TTL_MS } from "../../src/hubitat/hub";
import {
  activate,
  HSM_STATES,
  isActive,
  isSceneDevice,
  looksStale,
  options,
  validate,
} from "../../src/hubitat/target";
import type { Device } from "../../src/hubitat/types";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

function device(name: string, capabilities: string[], commands: string[]): Device {
  return { id: "1", name, label: "Movie Night", room: "", capabilities, commands, attributes: {} };
}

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

async function connect(devices: unknown[] = [LOCK_DEVICE]): Promise<FakeHub> {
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

// --- validate(): the guard that stops a value left over from another target. ---

it("accepts a value that belongs to its target and rejects one that doesn't", async () => {
  await connect();

  expect(await validate("hsm", "disarm")).toBe(true);
  expect(await validate("hsm", "2")).toBe(false); // a mode id, not an hsm state

  expect(await validate("mode", "2")).toBe(true);
  expect(await validate("mode", "disarm")).toBe(false);
});

it("validates a known mode id without a request, even after the mode list expires", async () => {
  const hub_ = await connect();
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + MODES_TTL_MS + 1);
  const before = hub_.requests.length;

  expect(await validate("mode", "2")).toBe(true);
  expect(hub_.requests.length).toBe(before);
  vi.restoreAllMocks();
});

// --- looksStale(): the same question, answered without a request. ---

it("flags a stale hsm value synchronously, at any status", () => {
  expect(looksStale("hsm", "not-a-state", "online")).toBe(true);
  expect(looksStale("hsm", "disarm", "online")).toBe(false);
  expect(looksStale("hsm", "not-a-state", "connecting")).toBe(true);
});

it("flags a mode only once a loaded list does not contain it", async () => {
  expect(looksStale("mode", "99", "connecting")).toBe(false);
  await connect();
  expect(looksStale("mode", "99", "online")).toBe(true);
  expect(looksStale("mode", "1", "online")).toBe(false);
});

// --- isActive(): is the hub already in the state this key would set? ---

it("is unknown until the hub has reported a state", () => {
  expect(isActive("mode", "1")).toBeUndefined();
  expect(isActive("hsm", "disarm")).toBeUndefined();
});

it("matches a mode by id or by name", async () => {
  await connect(); // fake hub: mode 1 "Day" is active
  expect(isActive("mode", "1")).toBe(true);
  expect(isActive("mode", "Day")).toBe(true);
  expect(isActive("mode", "2")).toBe(false);
});

it("matches an hsm state against what the hub reports", async () => {
  const hubServer = await connect(); // starts disarmed
  expect(isActive("hsm", "disarm")).toBe(true);
  expect(isActive("hsm", "armAway")).toBe(false);

  hubServer.emit({ source: "LOCATION", name: "hsmStatus", value: "armedAway" });
  await vi.waitFor(() => expect(isActive("hsm", "armAway")).toBe(true));
  expect(isActive("hsm", "disarm")).toBe(false);

  hubServer.emit({ source: "LOCATION", name: "hsmStatus", value: "allDisarmed" });
  await vi.waitFor(() => expect(isActive("hsm", "disarm")).toBe(true));
});

// --- activate(): two targets, two endpoints, no cross-contamination. ---

it("activates each target through its own endpoint", async () => {
  const hubServer = await connect();

  expect(await activate("mode", "2")).toBe(true);
  expect(await activate("hsm", "disarm")).toBe(true);

  const paths = hubServer.requests.filter((r) => !r.includes("/devices/all"));
  expect(paths.some((r) => r.includes("/modes/2"))).toBe(true);
  expect(paths.some((r) => r.includes("/hsm/disarm"))).toBe(true);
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
