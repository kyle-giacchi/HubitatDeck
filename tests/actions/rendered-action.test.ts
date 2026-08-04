import { expect, it, vi } from "vitest";
import { RenderedAction } from "../../src/actions/rendered-action";

type Settings = { label?: string };

/** A key that watches nothing real — the point is the lifecycle, not the source. */
class Probe extends RenderedAction<Settings> {
  readonly bound: string[] = [];
  readonly released: string[] = [];
  readonly titles: string[] = [];
  /** Stands in for the store notifying a live key. */
  redraw: (image: string) => void = () => {};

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
  return { id, setImage: vi.fn(async () => {}) };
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
    setImage: vi.fn(async () => {}),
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
});

it("ignores panel events it does not own", async () => {
  const probe = new Probe();
  const action = panelAction({ label: "a" });

  await probe.onSendToPlugin({ action, payload: { event: "getDevices" } } as never);
  await probe.onSendToPlugin({ action, payload: {} } as never);

  expect(action.setSettings).not.toHaveBeenCalled();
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
