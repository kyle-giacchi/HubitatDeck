import streamDeck from "@elgato/streamdeck";
import { afterEach, expect, it, vi } from "vitest";
import { HubControl } from "../../src/actions/hub-control";
import { hub } from "../../src/hubitat/hub";
import { HSM_STATES } from "../../src/hubitat/target";
import { applyLook } from "../../src/render/look";
import { startFakeHub, type FakeHub } from "../fixtures/fake-hub";

// The target rules themselves (options/validate/looksStale/activate) are tested
// directly in tests/hubitat/target.test.ts. What is left here is the wiring:
// that HubControl reaches those rules from the press, render, and PI paths.

// --- Pressing the key: three distinct endpoints, no cross-contamination. ---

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

it("pressing a mode target hits /modes/{id} only", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-mode");
  const settings = { target: "mode" as const, value: "2" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/modes/2"))).toBe(true);
  expect(fake.requests.some((r) => r.includes("/hsm/"))).toBe(false);
  // "/devices/all" is the initial device-list fetch from configure(); no
  // per-device command path should appear.
  expect(fake.requests.some((r) => /\/devices\/(?!all)/.test(r))).toBe(false);
  expect(action.showOk).toHaveBeenCalledTimes(1);
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("pressing an hsm target hits /hsm/{state} only", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-hsm");
  const settings = { target: "hsm" as const, value: "armAway" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.some((r) => r.includes("/hsm/armAway"))).toBe(true);
  expect(fake.requests.some((r) => r.includes("/modes/"))).toBe(false);
  expect(fake.requests.some((r) => /\/devices\/(?!all)/.test(r))).toBe(false);
  expect(action.showOk).toHaveBeenCalledTimes(1);
});

it("alerts instead of sending anything when target or value is missing", async () => {
  const control = new HubControl();
  const action = fakeAction("ctx-empty");

  await control.onKeyUp({ action, payload: { settings: {} } } as never);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();

  await control.onKeyUp({ action, payload: { settings: { target: "mode" } } } as never);
  expect(action.showAlert).toHaveBeenCalledTimes(2);
});

it("guards against an unknown/removed mode id: alerts without ever contacting the hub", async () => {
  // The fake hub's fixture modes are ids "1" and "2" (see fake-hub.ts); a
  // value that matches neither must be rejected client-side, not forwarded
  // and left to the hub to reject.
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-stale-mode");
  const settings = { target: "mode" as const, value: "does-not-exist" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  // Validating membership reads /modes (harmless, same list the PI already
  // fetched); the write endpoint for the bogus id must never be hit.
  expect(fake.requests.some((r) => r.includes("/modes/does-not-exist"))).toBe(false);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

it("CRITICAL regression: a value left over from switching target away from Mode must not actuate the wrong endpoint", async () => {
  // Reproduces the exact scenario from review: key configured as Mode ->
  // "Day" (value "2"), Control switched to HSM without picking a new "Set
  // To" yet, then pressed. If onKeyUp trusted `value` just because it and
  // `target` were both non-empty, this would fire hub.hsm("2") against a
  // value that was never a valid hsm state.
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-stale-switch");
  // Settings as they'd be mid-edit: target already switched to "hsm", but
  // value is still "2" from when target was "mode".
  const settings = { target: "hsm" as const, value: "2" };
  const requestsBefore = fake.requests.length;

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(fake.requests.length).toBe(requestsBefore); // no request reached the hub at all
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

it("alerts when the hub rejects the access token (unauthorized)", async () => {
  fake = await startFakeHub({ token: "real-token" });
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: "wrong-token" });
  await vi.waitFor(() => expect(hub.status).toBe("unauthorized"));

  const control = new HubControl();
  const action = fakeAction("ctx-unauth");
  const settings = { target: "hsm" as const, value: "disarm" };

  await control.onKeyUp({ action, payload: { settings } } as never);

  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).not.toHaveBeenCalled();
});

// --- Icon: a stale hsm value must not render as fully configured
// ("ok", green) — pressing it is the only way to find out today for mode,
// but hsm can be caught for free since the check is synchronous.

function decode(dataUri: string): string {
  expect(dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
  return Buffer.from(dataUri.split(",")[1], "base64").toString("utf8");
}

it("renders the missing badge for an hsm value that isn't one of HSM_STATES", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-icon-hsm");
  control.onWillAppear({
    action,
    payload: { settings: { target: "hsm", value: "not-a-real-state" } },
  } as never);

  const svg = decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  expect(svg).toContain(">?<");
});

it("dims a key whose target is not the current state, and relights it on the socket event", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(fake?.connectionCount).toBe(1));

  const control = new HubControl();
  const action = fakeAction("ctx-active");
  control.onWillAppear({ action, payload: { settings: { target: "hsm", value: "armAway" } } } as never);
  const last = () => decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  const dimmed = last(); // hub is disarmed, so Arm Away is not the current state

  fake.emit({ source: "LOCATION", name: "hsmStatus", value: "armedAway" });
  await vi.waitFor(() => expect(last()).not.toBe(dimmed));

  const lit = last();
  fake.emit({ source: "LOCATION", name: "hsmStatus", value: "disarmed" });
  await vi.waitFor(() => expect(last()).toBe(dimmed));
  expect(lit).not.toBe(dimmed);
});

it("renders lit while the HSM state is unknown, as before tracking (ADR-0011)", async () => {
  fake = await startFakeHub({ noHsm: true });
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(fake?.connectionCount).toBe(1));

  const control = new HubControl();
  const action = fakeAction("ctx-unknown");
  control.onWillAppear({ action, payload: { settings: { target: "hsm", value: "armAway" } } } as never);
  const last = () => decode(action.setImage.mock.calls.at(-1)?.[0] as string);
  await vi.waitFor(() => expect(hub.hsmStatus).toBeUndefined());
  const unknown = last();

  // Becoming the known active state must not change the image: it was lit already.
  fake.emit({ source: "LOCATION", name: "hsmStatus", value: "armedAway" });
  await vi.waitFor(() => expect(hub.hsmStatus).toBe("armedAway"));
  expect(last()).toBe(unknown);
});

// --- onSendToPlugin: the PI's mode/hsm payload, distinct and correct.
// Proves both option lists are fetched and kept apart; the contents of
// each are target.test.ts' business.

it("getTargets replies with distinct mode/hsm option lists", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const control = new HubControl();

  await control.onSendToPlugin({
    action: { getSettings: async () => ({}) },
    payload: { event: "getTargets" },
  } as never);

  expect(sendToPI).toHaveBeenCalledTimes(1);
  const payload = sendToPI.mock.calls[0][0] as {
    event: string;
    status: string;
    targets: Array<{ value: string; label: string; options: unknown }>;
  };
  expect(payload.event).toBe("targets");
  expect(payload.status).toBe("online");
  expect(payload.targets).toEqual([
    {
      value: "mode",
      label: "Hub Mode",
      options: [
        { value: "1", label: "Day" },
        { value: "2", label: "Night" },
      ],
    },
    { value: "hsm", label: "Safety Monitor", options: HSM_STATES },
  ]);

  sendToPI.mockRestore();
});

// Stream Deck delivers a panel's own setSettings to the plugin only, never
// back to the panel. So changing "Control" reaches the panel again solely as
// this push — without it the "Set To" list keeps showing the old target's
// options, and its own target-switch handling never runs.
it("pushes the option lists and the new settings when the panel changes a setting", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const control = new HubControl();

  control.onDidReceiveSettings({
    action: { id: "ctx", setImage: async () => {} },
    payload: { settings: { target: "hsm" } },
  } as never);

  await vi.waitFor(() => expect(sendToPI).toHaveBeenCalledTimes(1));
  const payload = sendToPI.mock.calls[0][0] as { settings: { target: string } };
  expect(payload.settings).toEqual({ target: "hsm" });

  sendToPI.mockRestore();
});

it("drops a slow reply once another key's panel is open", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const open = vi.spyOn(streamDeck.ui, "action", "get").mockReturnValue({ id: "first" } as never);
  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);

  const reply = new HubControl().onSendToPlugin({
    action: { getSettings: async () => ({}) },
    payload: { event: "getTargets" },
  } as never);
  await Promise.resolve(); // settings read, reply now waiting on the hub
  open.mockReturnValue({ id: "second" } as never);
  await reply;

  expect(sendToPI).not.toHaveBeenCalled();
  open.mockRestore();
  sendToPI.mockRestore();
});

it("ignores a sendToPlugin message that isn't getTargets", async () => {
  const sendToPI = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const control = new HubControl();

  await control.onSendToPlugin({ payload: { event: "somethingElse" } } as never);

  expect(sendToPI).not.toHaveBeenCalled();
  sendToPI.mockRestore();
});

// --- Lifecycle: hub status subscription released on willDisappear (no leak). ---

it("stops redrawing after onWillDisappear (hub status subscription is released)", async () => {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-lifecycle");
  const settings = { target: "hsm" as const, value: "disarm" };

  control.onWillAppear({ action, payload: { settings } } as never);
  const callsAfterAppear = action.setImage.mock.calls.length;
  expect(callsAfterAppear).toBeGreaterThan(0);

  control.onWillDisappear({ action } as never);

  await fake.close();
  await vi.waitFor(() => expect(hub.status).toBe("offline"), { timeout: 5000 });
  // Give the (now-unsubscribed) status listener a moment to have redrawn if
  // it were still wired up.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(action.setImage.mock.calls.length).toBe(callsAfterAppear);
  errorLog.mockRestore();
  fake = undefined; // already closed above
}, 10000);

it("rings an active target in the Default Accent, and redraws a visible key when it changes", async () => {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction("ctx-accent");
  control.onWillAppear({ action, payload: { settings: { target: "mode", value: "1" } } } as never);
  const svg = () => Buffer.from(action.setImage.mock.lastCall![0].split(",")[1], "base64").toString();

  applyLook({ defaultOnStateAccentColor: "#123456" });
  expect(svg()).toContain("#123456");

  control.onWillDisappear({ action, payload: {} } as never);
  action.setImage.mockClear();
  applyLook({});
  expect(action.setImage).not.toHaveBeenCalled();
});

// --- Hold to Confirm. ---

async function holdSetup(id: string, extra: object = { holdToConfirm: true }) {
  fake = await startFakeHub();
  await hub.configure({ apiUrl: fake.apiUrl, accessToken: fake.token });
  await vi.waitFor(() => expect(hub.status).toBe("online"));

  const control = new HubControl();
  const action = fakeAction(id);
  const ev = { action, payload: { settings: { target: "hsm", value: "disarm", ...extra } } } as never;
  const sends = () => fake!.requests.filter((r) => r.includes("/hsm/disarm")).length;
  // Only the press timer is faked; the fetch to the fake hub runs for real.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  return { control, action, ev, sends };
}

/** Lets anything wrongly sent reach the fake hub before asserting it did not. */
async function settle() {
  vi.useRealTimers();
  await new Promise((resolve) => setTimeout(resolve, 50));
}

it("hold to confirm off: acts on key up, as before", async () => {
  const { control, action, ev, sends } = await holdSetup("ctx-off", {});
  control.onKeyDown(ev);
  vi.advanceTimersByTime(5_000);
  await settle();
  expect(sends()).toBe(0);

  await control.onKeyUp(ev);
  expect(sends()).toBe(1);
  expect(action.showOk).toHaveBeenCalledTimes(1);
});

it("hold to confirm: a tap sends nothing and alerts", async () => {
  const { control, action, ev, sends } = await holdSetup("ctx-tap");
  control.onKeyDown(ev);
  await control.onKeyUp(ev);
  vi.advanceTimersByTime(5_000);
  await settle();

  expect(sends()).toBe(0);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
});

it("hold to confirm: a hold sends while held, and key up does not send again", async () => {
  const { control, action, ev, sends } = await holdSetup("ctx-hold");
  control.onKeyDown(ev);
  vi.advanceTimersByTime(500);
  vi.useRealTimers();
  await vi.waitFor(() => expect(action.showOk).toHaveBeenCalledTimes(1));

  await control.onKeyUp(ev);
  await settle();
  expect(sends()).toBe(1);
  expect(action.showAlert).not.toHaveBeenCalled();
});

it("hold to confirm: disappearing mid-hold sends nothing", async () => {
  const { control, action, ev, sends } = await holdSetup("ctx-gone");
  control.onKeyDown(ev);
  control.onWillDisappear({ action } as never);
  vi.advanceTimersByTime(5_000);
  await settle();
  expect(sends()).toBe(0);
});

it("hold to confirm is ignored in a multi-action: it sends at once", async () => {
  const { control, ev, sends } = await holdSetup("ctx-multi");
  (ev as { payload: { isInMultiAction?: boolean } }).payload.isInMultiAction = true;
  control.onKeyDown(ev);
  vi.useRealTimers(); // nothing is timed here, and the send needs a real clock
  await control.onKeyUp(ev);
  await settle();
  expect(sends()).toBe(1);
});

