import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";
import { EventSocket, backoffDelay, parseHubEvent } from "../../src/hubitat/events";
import type { HubEvent } from "../../src/hubitat/types";

let hub: FakeHub;
let socket: EventSocket | undefined;
afterEach(async () => {
  socket?.stop();
  socket = undefined;
  await hub?.close();
});

it("doubles the backoff delay and caps it at 30s", () => {
  expect(backoffDelay(0)).toBe(2_000);
  expect(backoffDelay(1)).toBe(4_000);
  expect(backoffDelay(2)).toBe(8_000);
  expect(backoffDelay(3)).toBe(16_000);
  expect(backoffDelay(4)).toBe(30_000);
  expect(backoffDelay(99)).toBe(30_000);
});

it("normalises the numeric deviceId to a string", () => {
  const event = parseHubEvent(
    JSON.stringify({ source: "DEVICE", name: "switch", value: "on", deviceId: 42 }),
  );
  expect(event).toEqual({ source: "DEVICE", name: "switch", value: "on", deviceId: "42" });
});

it("returns null for malformed payloads", () => {
  expect(parseHubEvent("not json")).toBeNull();
  expect(parseHubEvent(JSON.stringify({ nope: true }))).toBeNull();
});

it("keeps a location event that has no deviceId", () => {
  const event = parseHubEvent(JSON.stringify({ source: "LOCATION", name: "mode", value: "Night" }));
  expect(event).toEqual({ source: "LOCATION", name: "mode", value: "Night", deviceId: undefined });
});

it("connects and delivers events", async () => {
  hub = await startFakeHub();
  const events: HubEvent[] = [];
  const online = vi.fn();

  socket = new EventSocket({
    host: hub.host,
    onEvent: (e) => events.push(e),
    onStatus: (s) => s === "online" && online(),
  });
  socket.start();

  await vi.waitFor(() => expect(online).toHaveBeenCalled());
  hub.emit({ source: "DEVICE", name: "switch", value: "on", deviceId: 1 });

  await vi.waitFor(() => expect(events).toHaveLength(1));
  expect(events[0].deviceId).toBe("1");
});

it("reports offline and schedules a retry when the hub goes away", async () => {
  const warn = vi.spyOn(streamDeck.logger, "warn").mockImplementation(() => streamDeck.logger);
  hub = await startFakeHub();
  const statuses: string[] = [];

  socket = new EventSocket({
    host: hub.host,
    onEvent: () => {},
    onStatus: (s) => statuses.push(s),
  });
  socket.start();

  await vi.waitFor(() => expect(statuses).toContain("online"));
  await hub.close();
  await vi.waitFor(() => expect(statuses).toContain("offline"), { timeout: 5_000 });

  // Finding 1: each retry must be logged with the attempt number and the delay.
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(/attempt 1.*2000ms/));
  warn.mockRestore();
});

it("stays offline across retries instead of flapping back to connecting", async () => {
  const warn = vi.spyOn(streamDeck.logger, "warn").mockImplementation(() => streamDeck.logger);
  hub = await startFakeHub();
  const statuses: string[] = [];

  socket = new EventSocket({ host: hub.host, onEvent: () => {}, onStatus: (s) => statuses.push(s) });
  socket.start();
  await vi.waitFor(() => expect(statuses).toContain("online"));

  await hub.close();
  await vi.waitFor(() => expect(statuses).toContain("offline"), { timeout: 5_000 });
  // Long enough for the 2s retry to fire and fail again. "connecting" renders as
  // a healthy key, so one here means the whole deck strobes for the outage.
  await new Promise((r) => setTimeout(r, 2_600));
  expect(statuses.slice(statuses.indexOf("offline"))).not.toContain("connecting");

  warn.mockRestore();
}, 10_000);

it("start() is idempotent and does not orphan a connection", async () => {
  hub = await startFakeHub();
  const online = vi.fn();

  socket = new EventSocket({
    host: hub.host,
    onEvent: () => {},
    onStatus: (s) => s === "online" && online(),
  });
  socket.start();
  socket.start();

  await vi.waitFor(() => expect(online).toHaveBeenCalled());
  await vi.waitFor(() => expect(hub.connectionCount).toBe(1));
});

it("stop() prevents any further reconnect", async () => {
  hub = await startFakeHub();
  const statuses: string[] = [];
  socket = new EventSocket({ host: hub.host, onEvent: () => {}, onStatus: (s) => statuses.push(s) });
  socket.start();
  await vi.waitFor(() => expect(statuses).toContain("online"));

  socket.stop();
  const seen = statuses.length;
  await new Promise((r) => setTimeout(r, 300));
  expect(statuses).toHaveLength(seen);
});
