import { afterEach, expect, it, vi } from "vitest";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";
import { Hub } from "../../src/hubitat/hub";

let fake: FakeHub;
let hub: Hub;
afterEach(async () => {
  hub?.dispose();
  await fake?.close();
});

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

it("does not open a socket for a cloud endpoint", async () => {
  hub = new Hub();
  await hub.configure({
    apiUrl: "https://cloud.hubitat.com/api/abc/apps/12",
    accessToken: "t",
  });
  // The cloud host is unreachable in tests; the point is that status is never
  // driven by a socket, and configure() resolves rather than hanging.
  expect(hub.status).toBe("offline");
}, 15_000);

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

it("switching from a local endpoint to a cloud one does not leave the old socket open", async () => {
  fake = await startFakeHub();
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(fake.connectionCount).toBe(1));

  await hub.configure({ apiUrl: "https://cloud.hubitat.com/api/abc/apps/12", accessToken: "t" });
  await vi.waitFor(() => expect(fake.connectionCount).toBe(0));
}, 15_000);

it("reconfiguring with a corrected token resumes from unauthorized", async () => {
  fake = await startFakeHub({ token: "right" });
  hub = new Hub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong" });
  expect(hub.status).toBe("unauthorized");

  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "right" });
  await vi.waitFor(() => expect(hub.status).toBe("online"));
  expect(await hub.send("1", "on")).toBe(true);
});
