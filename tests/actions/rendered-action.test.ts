import { expect, it, vi } from "vitest";
import { RenderedAction } from "../../src/actions/rendered-action";

type Settings = { label?: string };

/** A key that watches nothing real — the point is the lifecycle, not the source. */
class Probe extends RenderedAction<Settings> {
  readonly bound: string[] = [];
  readonly released: string[] = [];

  protected override bind(settings: Settings, setImage: (image: string) => void): () => void {
    const label = settings.label ?? "none";
    this.bound.push(label);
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

it("is safe to disappear twice, or without ever having appeared", () => {
  const probe = new Probe();
  const action = fakeAction("ctx-1");

  expect(() => probe.onWillDisappear({ action } as never)).not.toThrow();

  appear(probe, action, { label: "a" });
  probe.onWillDisappear({ action } as never);
  probe.onWillDisappear({ action } as never);

  expect(probe.released).toEqual(["a"]);
});
