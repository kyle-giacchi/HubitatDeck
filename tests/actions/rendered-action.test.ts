import streamDeck from "@elgato/streamdeck";
import { expect, it, vi } from "vitest";
import { DeviceKey, RenderedAction } from "../../src/actions/rendered-action";
import { CLOUD_POLL_MS, hub } from "../../src/hubitat/hub";
import type { IconOptions } from "../../src/render/icon";

type Settings = { label?: string };

/** A key that watches nothing real — the point is the lifecycle, not the source. */
class Probe extends RenderedAction<Settings> {
  readonly bound: string[] = [];
  readonly released: string[] = [];
  readonly titles: string[] = [];
  /** Stands in for the store notifying a live key. */
  redraw: (image: string) => void = () => {};
  pushed = 0;

  protected override async sendOptions(): Promise<void> {
    this.pushed += 1;
  }

  /** `feedback` is protected; every action reaches it the same way. */
  send(action: { showOk(): Promise<void>; showAlert(): Promise<void> }, ok: boolean) {
    return this.feedback(action, ok);
  }

  protected override bind(
    settings: Settings,
    setImage: (image: string) => void,
    title = "",
  ): () => void {
    const label = settings.label ?? "none";
    this.bound.push(label);
    this.titles.push(title);
    this.redraw = setImage;
    setImage(`image:${label}`);
    return () => this.released.push(label);
  }
}

function fakeAction(id: string) {
  return { id, setImage: vi.fn(async (_image: string) => {}) };
}

function appear(probe: Probe, action: ReturnType<typeof fakeAction>, settings: Settings): void {
  probe.onWillAppear({ action, payload: { settings } } as never);
}

function settingsChanged(
  probe: Probe,
  action: ReturnType<typeof fakeAction>,
  settings: Settings,
): void {
  probe.onDidReceiveSettings({ action, payload: { settings } } as never);
}

it("binds and draws when the key appears", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  appear(probe, action, { label: "a" });

  expect(probe.bound).toEqual(["a"]);
  expect(probe.released).toEqual([]);
  expect(action.setImage).toHaveBeenCalledWith("image:a");
});

it("releases the previous subscription before rebinding on new settings", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  appear(probe, action, { label: "a" });
  settingsChanged(probe, action, { label: "b" });
  settingsChanged(probe, action, { label: "c" });

  // Every rebind drops the one before it — otherwise each settings save would
  // stack another live listener on the same key.
  expect(probe.bound).toEqual(["a", "b", "c"]);
  expect(probe.released).toEqual(["a", "b"]);
});

it("releases the subscription when the key disappears", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  appear(probe, action, { label: "a" });
  probe.onWillDisappear({ action } as never);

  expect(probe.released).toEqual(["a"]);
});

it("keeps one subscription per key, not one per action instance", () => {
  const probe = new Probe();
  const first = fakeAction("ctx-1");
  const second = fakeAction("ctx-2");

  appear(probe, first, { label: "a" });
  appear(probe, second, { label: "b" });
  probe.onWillDisappear({ action: first } as never);

  // Releasing one key must not touch the other.
  expect(probe.released).toEqual(["a"]);
});

it("does not re-send an image identical to the one the key already shows", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  appear(probe, action, { label: "a" });
  probe.redraw("image:a"); // a `power` event on a key that doesn't draw power
  probe.redraw("image:a");
  probe.redraw("image:b");

  expect(action.setImage.mock.calls).toEqual([["image:a"], ["image:b"]]);
});

it("re-sends the first image after a page flip, even if unchanged", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  appear(probe, action, { label: "a" });
  probe.onWillDisappear({ action } as never);
  appear(probe, action, { label: "a" });

  // Stream Deck does not keep the image across a disappear; skipping this
  // redraw would leave the key blank.
  expect(action.setImage.mock.calls).toEqual([["image:a"], ["image:a"]]);
});

it("is safe to disappear twice, or without ever having appeared", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  expect(() => probe.onWillDisappear({ action } as never)).not.toThrow();

  appear(probe, action, { label: "a" });
  probe.onWillDisappear({ action } as never);
  probe.onWillDisappear({ action } as never);

  expect(probe.released).toEqual(["a"]);
});

// --- The panel events every action answers identically. ---

function panelAction(settings: Settings & { customIcon?: string }) {
  return {
    id: "ctx-1",
    setImage: vi.fn(async (_image: string) => {}),
    getSettings: vi.fn(async () => settings),
    setSettings: vi.fn(async () => {}),
  };
}

it("clears a custom icon from the plugin side, preserving the rest of the settings", async () => {
  const probe = new Probe();
  const action = panelAction({ label: "a", customIcon: "data:image/png;base64,AAA" });

  await probe.onSendToPlugin({ action, payload: { event: "clearIcon" } } as never);

  // "" rather than dropped: sdpi-file needs an explicit empty value to fall
  // back to its placeholder, and the panel never sees its own writes — so this
  // has to be the plugin's write or the file name stays on screen.
  expect(action.setSettings).toHaveBeenCalledWith({ label: "a", customIcon: "" });
  // The write is not echoed back, so the panel is re-sent from here.
  expect(probe.pushed).toBe(1);
});

it("ignores panel events it does not own", async () => {
  const probe = new Probe();
  const action = panelAction({ label: "a" });

  await probe.onSendToPlugin({ action, payload: { event: "getDevices" } } as never);
  await probe.onSendToPlugin({ action, payload: {} } as never);

  expect(action.setSettings).not.toHaveBeenCalled();
});

it("pushes the panel's options on a settings change and on its own request", async () => {
  const probe = new Probe();
  const action = panelAction({ label: "a" });

  probe.onDidReceiveSettings({ action, payload: { settings: { label: "a" } } } as never);
  await probe.onSendToPlugin({ action, payload: { event: "getDevices" } } as never);
  await probe.onSendToPlugin({ action, payload: { event: "getTargets" } } as never);
  await probe.onSendToPlugin({ action, payload: { event: "refresh" } } as never);
  // Not an options request, and not this action's business.
  await probe.onSendToPlugin({ action, payload: { event: "nonsense" } } as never);

  expect(probe.pushed).toBe(4);
});

it("shows ok on success and alerts on failure, for every action", async () => {
  const probe = new Probe();
  const action = { showOk: vi.fn(async () => {}), showAlert: vi.fn(async () => {}) };

  await probe.send(action, true);
  expect(action.showOk).toHaveBeenCalledTimes(1);
  expect(action.showAlert).not.toHaveBeenCalled();

  await probe.send(action, false);
  expect(action.showAlert).toHaveBeenCalledTimes(1);
  expect(action.showOk).toHaveBeenCalledTimes(1);
});

// --- DeviceKey: the bind four actions used to each own a copy of. ---

type KeyProbeSettings = { deviceId?: string; iconStyle?: string; textSize?: number };

class KeyProbe extends DeviceKey<KeyProbeSettings> {
  options: IconOptions | undefined;

  protected override iconOptions(settings: KeyProbeSettings, title: string): IconOptions {
    this.options = super.iconOptions(settings, title);
    return this.options;
  }
}

function drawnOptions(settings: KeyProbeSettings, title = ""): IconOptions {
  const probe = new KeyProbe();
  probe.onTitleParametersDidChange({
    action: { id: "ctx-1", setImage: vi.fn(async (_image: string) => {}) },
    payload: { settings, title },
  } as never);
  return probe.options as IconOptions;
}

it("captions the key with the device name only when the user has not titled it", () => {
  // One rule, not four: Device Control used to silently skip this.
  expect(drawnOptions({ deviceId: "1" }).showName).toBe(true);
  expect(drawnOptions({ deviceId: "1" }, "Porch").showName).toBe(false);
  expect(drawnOptions({ deviceId: "1" }, "   ").showName).toBe(true);
});

it("coerces textSize once, in the base class rather than at four call sites", () => {
  expect(drawnOptions({ deviceId: "1", textSize: 24 }).textSize).toBe(24);
  // A blank box means "default", not 0.
  expect(drawnOptions({ deviceId: "1", textSize: "" as never }).textSize).toBeUndefined();
});

it("draws an unconfigured key with its styling, not stripped down to the icon", () => {
  const probe = new KeyProbe();
  const action = { id: "ctx-1", setImage: vi.fn(async (_image: string) => {}) };
  probe.onWillAppear({ action, payload: { settings: { iconStyle: "scene" } } } as never);

  // No device: still one draw, and the style the user chose still applies.
  expect(action.setImage).toHaveBeenCalledTimes(1);
  expect(probe.options?.iconStyle).toBe("scene");
});

it("resets every other setting when the key is pointed at a different device", () => {
  const probe = new KeyProbe();
  const action = {
    id: "ctx-1",
    setImage: vi.fn(async (_image: string) => {}),
    setSettings: vi.fn(async (_settings: KeyProbeSettings) => {}),
  };
  const appearWith = (settings: KeyProbeSettings) =>
    probe.onWillAppear({ action, payload: { settings } } as never);
  const changeTo = (settings: KeyProbeSettings) =>
    probe.onDidReceiveSettings({ action, payload: { settings } } as never);

  // A fresh key picking its first device keeps what it was configured with —
  // there is no previous device whose styling could be left stranded.
  appearWith({});
  changeTo({ deviceId: "1", iconStyle: "scene" });
  expect(action.setSettings).not.toHaveBeenCalled();

  // Anything else changing on the same device is an ordinary edit.
  changeTo({ deviceId: "1", iconStyle: "lock" });
  expect(action.setSettings).not.toHaveBeenCalled();

  // A new device: the glyph, the colours and the custom icon all described the
  // old one, so they go rather than half-apply to the new one.
  changeTo({ deviceId: "2", iconStyle: "lock" });
  expect(action.setSettings).toHaveBeenCalledWith({ deviceId: "2" });
  // Nothing echoes the write back, so the reset settings are drawn now.
  expect(probe.options?.iconStyle).toBeUndefined();

  // Two keys, one action instance: switching this one must not reset that one.
  const other = {
    id: "ctx-2",
    setImage: vi.fn(async (_image: string) => {}),
    setSettings: vi.fn(async (_settings: KeyProbeSettings) => {}),
  };
  probe.onWillAppear({ action: other, payload: { settings: { deviceId: "9" } } } as never);
  probe.onDidReceiveSettings({
    action: other,
    payload: { settings: { deviceId: "9", iconStyle: "scene" } },
  } as never);
  expect(other.setSettings).not.toHaveBeenCalled();
});

it("hands the key's title to bind, and rebinds only when it actually changes", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  appear(probe, action, { label: "a" });
  expect(probe.titles).toEqual([""]);

  probe.onTitleParametersDidChange({
    action,
    payload: { settings: { label: "a" }, title: "Porch" },
  } as never);
  expect(probe.titles).toEqual(["", "Porch"]);

  // Stream Deck re-sends the same title on every appear; that must not churn
  // the subscription.
  probe.onTitleParametersDidChange({
    action,
    payload: { settings: { label: "a" }, title: "Porch" },
  } as never);
  expect(probe.titles).toEqual(["", "Porch"]);

  // A key that goes away and comes back starts with no title again.
  probe.onWillDisappear({ action, payload: { settings: { label: "a" } } } as never);
  appear(probe, action, { label: "a" });
  expect(probe.titles).toEqual(["", "Porch", ""]);
});

it("previews with the title of the key whose panel is open", async () => {
  class Titled extends RenderedAction<{ label?: string }> {
    protected override bind(_s: { label?: string }, setImage: (image: string) => void, title = ""): () => void {
      setImage(`titled:${title}`);
      return () => {};
    }
    send = () => this.push({}, { event: "targets", targets: [], current: "" });
  }
  const open = vi.spyOn(streamDeck.ui, "action", "get").mockReturnValue({ id: "k" } as never);
  const sent = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const key = new Titled();
  key.onTitleParametersDidChange({
    action: { id: "k", setImage: vi.fn() },
    payload: { settings: {}, title: "Porch" },
  } as never);

  await key.send();

  expect(sent.mock.lastCall![0]).toMatchObject({ preview: "titled:Porch" });
  open.mockRestore();
  sent.mockRestore();
});

it("pushes the whole hub's device count, and the poll interval only on a cloud URL", async () => {
  class Listing extends RenderedAction<{ label?: string }> {
    protected override bind(): () => void {
      return () => {};
    }
    send = () => this.push({}, { event: "devices", devices: [] });
  }
  const sent = vi.spyOn(streamDeck.ui, "sendToPropertyInspector").mockResolvedValue(undefined);
  const devices = vi.spyOn(hub, "devices").mockReturnValue([{}, {}] as never);
  const cloud = vi.spyOn(hub, "isCloud", "get").mockReturnValue(false);
  const key = new Listing();

  await key.send();
  // The panel lists nothing; the hub still has two.
  expect(sent.mock.lastCall![0]).toMatchObject({ deviceCount: 2, cloud: undefined });

  cloud.mockReturnValue(true);
  await key.send();
  expect(sent.mock.lastCall![0]).toMatchObject({ cloud: CLOUD_POLL_MS / 1000 });

  vi.restoreAllMocks();
});
