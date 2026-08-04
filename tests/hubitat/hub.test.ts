import dns, { type LookupOptions } from "node:dns";
import { afterEach, expect, it, vi } from "vitest";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";
import { Hub } from "../../src/hubitat/hub";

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

// Mirrors the private CLOUD_POLL_MS in hub.ts; not exported, so duplicated here.
const CLOUD_POLL_MS = 30_000;

/**
 * Advances the fake clock by `ms` and then flushes a couple of empty (0ms)
 * advances. The interval callback fires real fetch() calls against the fake
 * hub's real socket; the response arrives via the real event loop's poll
 * phase, which lags one microtask-flush behind advanceTimersByTimeAsync's own
 * return. Verified empirically: without the extra flushes, an observed
 * request count is consistently one tick stale.
 */
async function tick(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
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

  expect(hub.devices()).toHaveLength(3);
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
    expect(fake.requests.length).toBe(afterLoad + 1); // exactly one refresh per tick
    expect(fake.connectionCount).toBe(0);

    await tick(CLOUD_POLL_MS);
    expect(fake.requests.length).toBe(afterLoad + 2); // and it keeps ticking

    hub.dispose();
    const afterDispose = fake.requests.length;
    await tick(CLOUD_POLL_MS * 2);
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

    fake.setToken("rotated"); // the user's token was revoked/rotated on the hub
    await tick(CLOUD_POLL_MS);
    expect(hub.status).toBe("unauthorized");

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

it("calling configure() twice does not leave a second socket open", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });

  await vi.waitFor(() => expect(hub.status).toBe("online"));
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));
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
    await tick(0); // socket.close() finishes its handshake over a real round trip
    expect(fake.connectionCount).toBe(0); // old socket closed, not just orphaned

    const before = fake.requests.length;
    await tick(CLOUD_POLL_MS);
    expect(fake.requests.length).toBe(before + 1); // and the poll is actually running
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
  expect(hub.devices()).toHaveLength(3);
  expect(hub.device("9")).toBeUndefined();

  // Only B's socket is live and tracked; A's must not be an orphaned, untracked survivor.
  await vi.waitFor(() => expect(fake.connectionCount).toBe(0));
  await vi.waitFor(() => expect(fake2.connectionCount).toBe(1));

  hub.dispose();
  await vi.waitFor(() => expect(fake2.connectionCount).toBe(0));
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
