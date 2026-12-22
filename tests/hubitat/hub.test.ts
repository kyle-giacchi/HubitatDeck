import dns, { type LookupOptions } from "node:dns";
import { afterEach, expect, it, vi } from "vitest";
import streamDeck from "@elgato/streamdeck";
import { SAMPLE_DEVICES, startFakeHub, type FakeHub } from "../fixtures/fake-hub";
import { HubitatAuthError, HubitatClient } from "../../src/hubitat/client";
import { CLOUD_POLL_MS, Hub, MODES_TTL_MS } from "../../src/hubitat/hub";

// One refresh reads the device list, the mode list and HSM state.
const REFRESH_REQUESTS = 3;

let fake: FakeHub;
let fake2: FakeHub | undefined;
let hub: Hub;
afterEach(async () => {
  hub?.dispose();
  vi.useRealTimers();
  await fake?.close();
  await fake2?.close();
});

/**
 * isCloudUrl() (client.ts) decides "cloud" purely by hostname, so exercising the
 * cloud branch for real means an actual cloud-shaped hostname has to resolve
 * to the fake hub instead of failing DNS. Patches node:dns for the duration of
 * one test and restores it — this must never leak into other test files.
 */
function fakeCloudDns(): () => void {
  const original = dns.lookup;
  // @ts-expect-error -- overriding only the (hostname, options, callback) overload the fetch stack uses
  dns.lookup = (hostname: string, options: LookupOptions | ((...a: unknown[]) => void), callback?: (...a: unknown[]) => void) => {
    const cb = typeof options === "function" ? options : callback!;
    if (hostname === "cloud.hubitat.com") {
      // undici (global fetch) calls dns.lookup with { all: true }, expecting an address array back.
      const wantsAll = typeof options === "object" && options !== null && options.all;
      return wantsAll ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4);
    }
    // @ts-expect-error -- delegating to the real implementation for every other host
    return original(hostname, options, callback);
  };
  return () => {
    dns.lookup = original;
  };
}

function cloudUrlFor(target: FakeHub): string {
  const { port, pathname } = new URL(target.apiUrl);
  return `http://cloud.hubitat.com:${port}${pathname}`;
}

// Captured before any test installs fake timers, so this always refers to the
// genuine setTimeout even while vi.useFakeTimers() is active elsewhere.
const realSetTimeout = setTimeout;

/**
 * Advances the fake clock by `ms`, then gives the real event loop a short,
 * bounded window of real wall-clock time. The interval callback fires a real
 * fetch() against the fake hub's real socket; the response arrives via the
 * real event loop's poll phase, which advanceTimersByTimeAsync alone does not
 * wait for. This window is fixed and small (20ms) and is NOT "wait long
 * enough for the interval" (that part is the synthetic `ms` advance) - it is
 * only "give an already-in-flight localhost request a moment to land".
 *
 * Callers must not treat this as sufficient proof on its own: every use below
 * pairs the very next tick with a `vi.waitFor` assertion, so a request that
 * is still short one more real turn of the event loop makes the test fail
 * loudly (waitFor keeps polling and re-advancing fake time) instead of
 * silently reading a stale count. Negative ("stayed the same") assertions
 * only rely on this same tick()+waitFor combination *after* it has already
 * been proven, earlier in the same test, to reliably observe a real tick -
 * so an under-flushed negative check cannot be mistaken for "no request was
 * made".
 */
async function tick(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await new Promise<void>((resolve) => realSetTimeout(resolve, 20));
}

it("is unconfigured until both settings are present", async () => {
  hub = new Hub();
  expect(hub.status).toBe("unconfigured");

  await hub.configure({ apiUrl: "http://192.168.1.2/apps/api/1" });
  expect(hub.status).toBe("unconfigured");
});

it("loads devices and goes online", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  expect(hub.devices()).toHaveLength(SAMPLE_DEVICES.length);
  expect(hub.device("1")?.label).toBe("Kitchen Light");
  await vi.waitFor(() => expect(hub.status).toBe("online"));
});

it("reports unauthorized on a bad token and sends no commands", async () => {
  fake = await startFakeHub({ token: "right" });
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong" });

  expect(hub.status).toBe("unauthorized");
  expect(await hub.send("1", "on")).toBe(false);
});

it("pushes socket events through to subscribers", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const listener = vi.fn();
  hub.subscribe("1", listener);
  fake.emit({ source: "DEVICE", name: "switch", value: "on", deviceId: 1 });

  await vi.waitFor(() => expect(listener).toHaveBeenCalled());
  expect(hub.device("1")?.attributes.switch).toBe("on");
});

it("applies a command optimistically so the key does not lag the hub", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  expect(await hub.send("1", "on")).toBe(true);
  expect(hub.device("1")?.attributes.switch).toBe("on");

  expect(await hub.send("1", "setLevel", 55)).toBe(true);
  expect(hub.device("1")?.attributes.level).toBe(55);
});

it.each([
  ["lock", "unlocked"],
  ["unlock", "locked"],
])("leaves the lock attribute alone when the hub accepts %s but never confirms it", async (command, before) => {
  fake = await startFakeHub();
  fake.setDevices([{ ...SAMPLE_DEVICES[1], attributes: [{ name: "lock", currentValue: before }] }]);
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  expect(await hub.send("2", command)).toBe(true);
  expect(hub.device("2")?.attributes.lock).toBe(before);
});

it("trims a pasted access token, and treats a blank one as not set up", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "   " });
  expect(hub.status).toBe("unconfigured");

  await hub.configure({ apiUrl: fake.apiUrl, accessToken: ` ${fake.token}\n` });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
});

it("refresh() recovers from unauthorized once the hub accepts the token again", async () => {
  fake = await startFakeHub();
  fake.setErrorStatus(401);
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.status).toBe("unauthorized");

  fake.setErrorStatus(undefined);
  await hub.refresh();
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));
});

it("applies setColor and setColorTemperature optimistically, mode included", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  const map = JSON.stringify({ hue: 33, saturation: 80, level: 60 });
  expect(await hub.send("5", "setColor", map)).toBe(true);
  expect(hub.device("5")?.attributes).toMatchObject({ hue: 33, saturation: 80, level: 60, colorMode: "RGB" });

  expect(await hub.send("5", "setColorTemperature", 3000)).toBe(true);
  expect(hub.device("5")?.attributes).toMatchObject({ colorTemperature: 3000, colorMode: "CT" });

  // A value that is not a colour map changes nothing locally.
  expect(await hub.send("5", "setColor", "not json")).toBe(true);
  expect(hub.device("5")?.attributes.colorMode).toBe("CT");
});

it("seeds mode and HSM from the hub, then tracks LOCATION socket events", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));

  expect(hub.currentMode).toBe("Day");
  expect(hub.hsmStatus).toBe("disarmed");
  expect(hub.modeName("2")).toBe("Night");

  const listener = vi.fn();
  hub.onLocation(listener);
  fake.emit({ source: "LOCATION", name: "mode", value: "Night", deviceId: 0 });
  await vi.waitFor(() => expect(hub.currentMode).toBe("Night"));
  fake.emit({ source: "LOCATION", name: "hsmStatus", value: "armedAway" });
  await vi.waitFor(() => expect(hub.hsmStatus).toBe("armedAway"));
  expect(listener).toHaveBeenCalledTimes(2);
});

it("hsm() serves the tracked state without asking the hub again", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  const hsmRequests = () => fake.requests.filter((r) => r.includes("/hsm")).length;
  const seeded = hsmRequests();
  expect(await hub.hsm()).toBe("disarmed");
  expect(await hub.hsm()).toBe("disarmed");
  expect(hsmRequests()).toBe(seeded);
});

it("refuses a command the device does not report — ADR-0002's staleness guard", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  expect(await hub.send("3", "on")).toBe(false); // device "3" reports no commands
  expect(await hub.send("nonexistent", "on")).toBe(false);
});

it("polls a cloud endpoint every 30s instead of opening a socket", async () => {
  fake = await startFakeHub();
  const restoreDns = fakeCloudDns();
  vi.useFakeTimers();
  try {
    hub = new Hub();
    await hub.configure({ apiUrl: cloudUrlFor(fake), accessToken: fake.token });

    expect(hub.status).toBe("online");
    expect(fake.connectionCount).toBe(0); // no eventsocket for a cloud endpoint

    const afterLoad = fake.requests.length;
    await tick(CLOUD_POLL_MS);
    await vi.waitFor(() => expect(fake.requests.length).toBe(afterLoad + REFRESH_REQUESTS)); // exactly one refresh per tick
    expect(fake.connectionCount).toBe(0);

    await tick(CLOUD_POLL_MS);
    // Second confirmed tick: proves ticking is alive and that tick()+waitFor
    // reliably observes it, before we rely on the same combo for a negative.
    await vi.waitFor(() => expect(fake.requests.length).toBe(afterLoad + 2 * REFRESH_REQUESTS));

    hub.dispose();
    const afterDispose = fake.requests.length;
    await tick(CLOUD_POLL_MS * 2); // two more interval-widths' worth of virtual time
    expect(fake.requests.length).toBe(afterDispose); // dispose() leaves no interval pending
  } finally {
    restoreDns();
  }
});

it("an auth failure during a cloud poll tick stops the poll instead of retrying a bad token", async () => {
  fake = await startFakeHub();
  const restoreDns = fakeCloudDns();
  vi.useFakeTimers();
  try {
    hub = new Hub();
    await hub.configure({ apiUrl: cloudUrlFor(fake), accessToken: fake.token });
    expect(hub.status).toBe("online");

    const afterLoad = fake.requests.length;
    await tick(CLOUD_POLL_MS);
    // Confirmed tick before the failure: proves ticking is alive and that
    // tick()+waitFor reliably observes it, before trusting the same combo
    // for the negative assertion below.
    await vi.waitFor(() => expect(fake.requests.length).toBe(afterLoad + REFRESH_REQUESTS));

    fake.setToken("rotated"); // the user's token was revoked/rotated on the hub
    await tick(CLOUD_POLL_MS);
    await vi.waitFor(() => expect(hub.status).toBe("unauthorized"));

    const afterAuthFailure = fake.requests.length;
    await tick(CLOUD_POLL_MS * 3);
    expect(fake.requests.length).toBe(afterAuthFailure); // no retry with the known-bad token
  } finally {
    restoreDns();
  }
});

it("reconfiguring away from a cloud endpoint stops its poll", async () => {
  fake = await startFakeHub();
  const restoreDns = fakeCloudDns();
  vi.useFakeTimers();
  try {
    hub = new Hub();
    await hub.configure({ apiUrl: cloudUrlFor(fake), accessToken: fake.token });
    expect(hub.status).toBe("online");

    const afterLoad = fake.requests.length;
    await tick(CLOUD_POLL_MS);
    // Confirmed tick before reconfiguring away: proves tick()+waitFor
    // reliably observes a live poll, before trusting the same combo below.
    await vi.waitFor(() => expect(fake.requests.length).toBe(afterLoad + REFRESH_REQUESTS));

    await hub.configure({}); // user clears settings
    expect(hub.status).toBe("unconfigured");

    const after = fake.requests.length;
    await tick(CLOUD_POLL_MS * 2);
    expect(fake.requests.length).toBe(after); // old poll is gone, not just superseded
  } finally {
    restoreDns();
  }
});

it("returns false from send when the hub is unreachable", async () => {
  // Closing the fake hub also drops the event socket, which logs its own
  // retry via console.error (see events.ts); stub it to keep output pristine.
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  fake = await startFakeHub();
  const apiUrl = fake.apiUrl;
  const token = fake.token;
  hub = new Hub();
  await hub.configure({ apiUrl, accessToken: token });
  await fake.close();

  expect(await hub.send("1", "on")).toBe(false);
  errorLog.mockRestore();
});

it("a transient send() failure does not force the hub offline while the socket stays healthy", async () => {
  // Regression test for Important-1 (fix round 1): closing the whole fake hub
  // (as the test above does) also drops the socket, which drives status to
  // offline on its own - that proves nothing about send()'s own catch block.
  // Here the socket stays connected and only the command request fails.
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  fake.setErrorStatus(500); // hub returns a server error for commands; socket is untouched
  expect(await hub.send("1", "on")).toBe(false);
  expect(hub.status).toBe("online"); // send()'s failure alone must not change status
  expect(fake.connectionCount).toBe(1); // socket never dropped
});

it("calling configure() twice does not leave a second socket open", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  await vi.waitFor(() => expect(hub.status).toBe("online"));
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));
});

it("re-configuring with unchanged credentials makes no hub request at all", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  // Stream Deck re-broadcasts global settings as the user types in the panel.
  const before = fake.requests.length;
  for (let i = 0; i < 5; i++) {
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  }
  expect(fake.requests.length).toBe(before);
  expect(fake.connectionCount).toBe(1); // and the live socket was never dropped
});

it("reconnect() replaces the socket and re-reads devices, despite unchanged credentials", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  const listRequests = () => fake.requests.filter((r) => r.includes("/devices/all")).length;
  const before = listRequests();

  await hub.reconnect();

  expect(listRequests()).toBe(before + 1);
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1)); // the old socket closed, not leaked
});

it("reconnect() does nothing when the hub was never configured", async () => {
  hub = new Hub();
  await hub.reconnect();
  expect(hub.status).toBe("unconfigured");
});

it("modes() reads the hub once and serves the cache until the TTL expires", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const modeRequests = () => fake.requests.filter((r) => r.includes("/modes")).length;
  expect(await hub.modes()).toHaveLength(2);
  expect(await hub.modes()).toHaveLength(2);
  expect(modeRequests()).toBe(1);

  vi.spyOn(Date, "now").mockReturnValue(Date.now() + MODES_TTL_MS + 1);
  expect(await hub.modes()).toHaveLength(2);
  expect(modeRequests()).toBe(2);
  vi.restoreAllMocks();
});

it("dispose() closes the socket connection", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));

  hub.dispose();
  await vi.waitFor(() => expect(fake.connectionCount).toBe(0));
});

it("switching from a local endpoint to a cloud one closes the old socket and starts polling", async () => {
  fake = await startFakeHub();
  const restoreDns = fakeCloudDns();
  vi.useFakeTimers();
  try {
    hub = new Hub();
    await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
    await vi.waitFor(() => expect(fake.connectionCount).toBe(1));

    await hub.configure({ apiUrl: cloudUrlFor(fake), accessToken: fake.token });
    await vi.waitFor(() => expect(fake.connectionCount).toBe(0)); // old socket closed, not just orphaned

    const before = fake.requests.length;
    await tick(CLOUD_POLL_MS);
    await vi.waitFor(() => expect(fake.requests.length).toBe(before + REFRESH_REQUESTS)); // and the poll is actually running
  } finally {
    restoreDns();
  }
});

it("a superseded configure() cannot resurrect after a later one wins (generation guard)", async () => {
  fake = await startFakeHub();
  fake2 = await startFakeHub();
  fake.setDevices([
    { id: "9", name: "Stale", label: "Should never appear", capabilities: [], commands: [], attributes: [] },
  ]);
  hub = new Hub();

  // Neither call is awaited before the next starts: configure(B) disposes and
  // supersedes configure(A) while A's own listDevices() fetch is still in flight.
  const first = hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  const second = hub.configure({ apiUrl: fake2.apiUrl, accessToken: fake2.token });
  await Promise.all([first, second]);
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  // B's devices win; A's late-arriving response must not have overwritten them.
  expect(hub.devices()).toHaveLength(SAMPLE_DEVICES.length);
  expect(hub.device("9")).toBeUndefined();

  // Only B's socket is live and tracked; A's must not be an orphaned, untracked survivor.
  await vi.waitFor(() => expect(fake.connectionCount).toBe(0));
  await vi.waitFor(() => expect(fake2?.connectionCount).toBe(1));

  hub.dispose();
  await vi.waitFor(() => expect(fake2?.connectionCount).toBe(0));
});

it("retries the initial load until the hub answers, with no second configure()", async () => {
  // Stream Deck launches at login, often before the network is up, and a hub
  // reboot takes ~90s: the first GET /devices/all failing must not leave the
  // plugin inert for the process lifetime.
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  const probe = await startFakeHub();
  const apiUrl = probe.apiUrl;
  const token = probe.token;
  const port = Number(new URL(apiUrl).port);
  await probe.close(); // nothing is listening on that port any more

  vi.useFakeTimers();
  hub = new Hub();
  await hub.configure({ apiUrl, accessToken: token });
  expect(hub.status).toBe("offline"); // and, before the fix, permanently so

  fake = await startFakeHub({ port, token }); // the hub finishes booting
  await tick(2_000); // first backoff step (events.ts backoffDelay(0))
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  expect(hub.devices()).toHaveLength(SAMPLE_DEVICES.length);

  // The retry got all the way to the transport, not just the device list.
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));
  errorLog.mockRestore();
});

it("does not retry a rejected token", async () => {
  fake = await startFakeHub({ token: "right" });
  vi.useFakeTimers();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong" });
  expect(hub.status).toBe("unauthorized");

  const after = fake.requests.length;
  await tick(60_000); // several backoff steps' worth of virtual time
  expect(fake.requests.length).toBe(after); // a bad token never heals; don't hammer the hub
});

it("a superseded configure() abandons its pending retry instead of writing into the new hub", async () => {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  const probe = await startFakeHub();
  const deadUrl = probe.apiUrl;
  const deadPort = Number(new URL(deadUrl).port);
  await probe.close();

  vi.useFakeTimers();
  hub = new Hub();
  await hub.configure({ apiUrl: deadUrl, accessToken: "test-token" });
  expect(hub.status).toBe("offline"); // a retry is now pending against deadPort

  fake2 = await startFakeHub(); // the user corrects the settings to a live hub
  await hub.configure({ apiUrl: fake2.apiUrl, accessToken: fake2.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  // Bring the abandoned address up with devices the new hub does not have.
  fake = await startFakeHub({ port: deadPort, token: "test-token" });
  fake.setDevices([
    { id: "9", name: "Stale", label: "Should never appear", capabilities: [], commands: [], attributes: [] },
  ]);
  await tick(60_000);
  expect(fake.requests).toHaveLength(0); // the old generation's timer is gone, not merely ignored
  expect(hub.device("9")).toBeUndefined();
  expect(hub.status).toBe("online");
  errorLog.mockRestore();
});

it("re-reads every device when the socket reconnects, so an outage loses no state", async () => {
  // Hubitat's event socket has no replay: without a resync, an attribute that
  // changed while the socket was down stays wrong on the key indefinitely.
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  fake = await startFakeHub();
  const token = fake.token;
  const port = Number(new URL(fake.apiUrl).port);
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  expect(hub.device("1")?.attributes.switch).toBe("off");

  vi.useFakeTimers();
  await fake.close(); // hub reboots; the socket drops
  await vi.waitFor(() => expect(hub.status).toBe("offline"));

  // While it was down, someone hit the wall switch.
  fake2 = await startFakeHub({ port, token });
  fake2.setDevices([
    {
      id: "1",
      name: "Generic Zigbee Dimmer",
      label: "Kitchen Light",
      capabilities: ["Switch"],
      commands: [{ command: "on" }],
      attributes: [{ name: "switch", currentValue: "on" }],
    },
  ]);

  await tick(2_000); // event socket's first backoff step
  await vi.waitFor(() => expect(hub.device("1")?.attributes.switch).toBe("on"));
  errorLog.mockRestore();
});

it("reconfiguring with a corrected token resumes from unauthorized", async () => {
  fake = await startFakeHub({ token: "right" });
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong" });
  expect(hub.status).toBe("unauthorized");

  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "right" });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  expect(await hub.send("1", "on")).toBe(true);
});

it("refresh() re-reads a device list that configure() would refuse to", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.devices()).toHaveLength(SAMPLE_DEVICES.length);

  fake.setDevices([
    ...SAMPLE_DEVICES,
    { id: "5", name: "Generic Switch", label: "Porch", capabilities: ["Switch"], commands: [], attributes: [] },
  ]);

  // Deliberately a no-op: re-saving unchanged credentials must not drop the
  // socket. That is exactly why an explicit refresh has to exist.
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.devices()).toHaveLength(SAMPLE_DEVICES.length);

  await hub.refresh();
  expect(hub.devices().map((d) => d.label)).toContain("Porch");
});

it("refresh() drops the cached mode list so a new mode appears", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  await hub.modes();
  const before = fake.requests.filter((r) => r.startsWith("/apps/api/1/modes")).length;
  await hub.modes(); // cached — no second request
  expect(fake.requests.filter((r) => r.startsWith("/apps/api/1/modes"))).toHaveLength(before);

  await hub.refresh();
  await hub.modes();
  expect(fake.requests.filter((r) => r.startsWith("/apps/api/1/modes")).length).toBe(before + 1);
});

it("caches device details and does not re-fetch them", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  const first = await hub.deviceDetails("4");
  expect(first?.enums).toEqual({ thermostatMode: ["heat", "cool", "auto", "off"] });

  const before = fake.requests.length;
  const second = await hub.deviceDetails("4");
  expect(second).toBe(first);
  expect(fake.requests.length).toBe(before);
});

it("exposes cached details synchronously, and nothing before the fetch", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  expect(hub.cachedDeviceDetails("4")).toBeUndefined();
  await hub.deviceDetails("4");
  expect(hub.cachedDeviceDetails("4")?.enums.thermostatMode).toEqual([
    "heat",
    "cool",
    "auto",
    "off",
  ]);
});

it("caches a failure instead of re-asking a hub that is down", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  fake.setErrorStatus(500);
  expect(await hub.deviceDetails("1")).toBeUndefined();

  const before = fake.requests.length;
  expect(await hub.deviceDetails("1")).toBeUndefined();
  expect(fake.requests.length).toBe(before);
});

it("re-fetches device details after refresh()", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await hub.deviceDetails("4");

  await hub.refresh();

  const before = fake.requests.length;
  await hub.deviceDetails("4");
  expect(fake.requests.length).toBeGreaterThan(before);
});

it("logs one warning, not three, when the hub rejects a refresh", async () => {
  fake = await startFakeHub({ errorStatus: 500 });
  hub = new Hub();
  const warn = vi.spyOn(streamDeck.logger, "warn");
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

it("drops a deleted mode from a local hub's list without a reconnect", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  expect(hub.isMissingMode("2")).toBe(false);

  const redraw = vi.fn();
  hub.onLocation(redraw);
  fake.setModes([{ id: 1, name: "Day", active: true }]);
  await vi.advanceTimersByTimeAsync(MODES_TTL_MS);

  await vi.waitFor(() => expect(hub.isMissingMode("2")).toBe(true));
  expect(redraw).toHaveBeenCalled();
});

it("retries a failed re-read while the socket stays up", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));
  await new Promise((resolve) => setTimeout(resolve, 50)); // let the client see the open

  fake.setErrorStatus(500);
  await hub.refresh();
  expect(hub.status).toBe("offline");

  fake.setErrorStatus(undefined);
  await vi.waitFor(() => expect(hub.status).toBe("online"), { timeout: 4000 });
});

it("reports unauthorized when a mode press finds the token revoked", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  fake.setToken("rotated");
  expect(await hub.setMode("2")).toBe(false);
  expect(hub.status).toBe("unauthorized");
});

it("forgets the old hub's devices when the credentials change", async () => {
  fake = await startFakeHub();
  fake2 = await startFakeHub({ errorStatus: 500 });
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await hub.configure({ apiUrl: fake2.apiUrl, accessToken: fake2.token });
  expect(hub.devices()).toEqual([]);
});

it("an older refresh failing late does not turn unauthorized into offline", async () => {
  const list = vi.spyOn(HubitatClient.prototype, "listDevices").mockResolvedValue([]);
  const spies = [
    list,
    vi.spyOn(HubitatClient.prototype, "listModes").mockResolvedValue([]),
    vi.spyOn(HubitatClient.prototype, "getHsm").mockResolvedValue("disarmed"),
  ];
  try {
    hub = new Hub();
    await hub.configure({ apiUrl: "https://cloud.hubitat.com/api/x/apps/1", accessToken: "t" });
    let fail!: (error: Error) => void;
    list.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    list.mockRejectedValueOnce(new HubitatAuthError());

    const slow = hub.refresh();
    await hub.refresh();
    fail(new Error("timeout"));
    await slow;

    expect(hub.status).toBe("unauthorized");
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
