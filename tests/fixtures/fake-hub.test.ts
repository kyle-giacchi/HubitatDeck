import { afterEach, expect, it } from "vitest";
import { startFakeHub, type FakeHub } from "./fake-hub";

let hub: FakeHub;
afterEach(async () => await hub?.close());

it("serves devices and rejects a bad token", async () => {
  hub = await startFakeHub({ token: "secret" });

  const ok = await fetch(`${hub.apiUrl}/devices/all?access_token=secret`);
  expect(ok.status).toBe(200);
  expect(await ok.json()).toBeInstanceOf(Array);

  const bad = await fetch(`${hub.apiUrl}/devices/all?access_token=wrong`);
  expect(bad.status).toBe(401);
});

it("pushes events over the websocket", async () => {
  hub = await startFakeHub();
  const ws = new WebSocket(`ws://${hub.host}/eventsocket`);
  const message = new Promise<string>((resolve) => {
    ws.onmessage = (e) => resolve(String(e.data));
  });
  await new Promise((r) => (ws.onopen = r));

  hub.emit({ source: "DEVICE", name: "switch", value: "on", deviceId: 1 });

  expect(JSON.parse(await message).value).toBe("on");
  ws.close();
});

it("rejects a command sent without its required argument", async () => {
  hub = await startFakeHub();
  const send = async (path: string) => (await fetch(`${hub.apiUrl}/devices/${path}?access_token=${hub.token}`)).status;
  expect(await send("6/push")).toBe(400);
  expect(await send("6/push/1")).toBe(200);
  expect(await send("1/on")).toBe(200);
});
