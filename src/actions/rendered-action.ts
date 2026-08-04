import {
  SingletonAction,
  type DidReceiveSettingsEvent,
  type SendToPluginEvent,
  type TitleParametersDidChangeEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";

import { hub } from "../hubitat/hub";

/**
 * A key whose image reflects live state.
 *
 * One live subscription per visible key: bound on willAppear, replaced on
 * didReceiveSettings, released on willDisappear. Getting that sequence wrong
 * leaks a listener per page flip and keeps drawing to a key that is gone, so
 * it is enforced here once instead of being restated in every action.
 * Subclasses say only what to draw.
 */
export abstract class RenderedAction<S extends JsonObject> extends SingletonAction<S> {
  readonly #subscriptions = new Map<string, () => void>();
  /** Last image sent per key, so an event that doesn't change what's drawn
   *  doesn't re-transmit it. The store notifies on *any* attribute, so a
   *  metering plug's `power` updates and every cloud poll would otherwise
   *  re-send the whole base64 image — the user's own icon included. */
  readonly #lastImage = new Map<string, string>();
  /** The user's own title per key. Stream Deck draws it over the bottom of the
   *  image, so a key that captions itself has to stand down when one is set. */
  readonly #titles = new Map<string, string>();

  /**
   * Draw the key now, and again on every change that affects it.
   *
   * @param title The user's title, or "" — the strip it occupies is the same
   * one a caption would use.
   * @returns The unsubscribe. Return a no-op when there is nothing to watch,
   * e.g. an unconfigured key that draws once and never changes.
   */
  protected abstract bind(
    settings: S,
    setImage: (image: string) => void,
    title?: string,
  ): () => void;

  override onWillAppear(ev: WillAppearEvent<S>): void {
    this.#rebind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<S>): void {
    this.#rebind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  /** Fires on appear as well as on edit, so this is also how the title is first
   *  learned — the willAppear payload does not carry it. */
  override onTitleParametersDidChange(ev: TitleParametersDidChangeEvent<S>): void {
    const title = ev.payload.title ?? "";
    if (this.#titles.get(ev.action.id) === title) return;
    this.#titles.set(ev.action.id, title);
    this.#rebind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override onWillDisappear(ev: WillDisappearEvent<S>): void {
    this.release(ev.action.id);
    this.#titles.delete(ev.action.id);
  }

  /**
   * The panel events every action answers the same way, because they come from
   * the shared first-run block (`ui/setup.js`) that all three panels inject.
   *
   * Subclasses handling their own events must call `super` first: "refresh"
   * changes what their options push should contain.
   */
  override async onSendToPlugin(ev: SendToPluginEvent<{ event?: string }, S>): Promise<void> {
    switch (ev.payload?.event) {
      case "refresh":
        await hub.refresh();
        break;
      case "clearIcon": {
        // Has to be the plugin's write, not the panel's: a property inspector
        // never sees its own setSettings, so a panel-side clear would leave
        // sdpi-file still displaying the file it just discarded.
        const settings = await ev.action.getSettings();
        // "" rather than undefined so the component receives an explicit empty
        // value and falls back to its placeholder. Every settings type this
        // base class serves carries customIcon; the cast is the price of not
        // constraining S to spell that out.
        await ev.action.setSettings({ ...settings, customIcon: "" } as S);
        break;
      }
    }
  }

  /**
   * The exact image the key would show for these settings, for the property
   * inspector's preview.
   *
   * `bind` draws once before it returns, so binding and immediately
   * unsubscribing is a synchronous render — and one that cannot drift from what
   * the key really shows, because it *is* the key's own render path.
   */
  protected preview(settings: S): string {
    let image = "";
    this.bind(settings, (drawn) => {
      image = drawn;
    })();
    return image;
  }

  /** Drops the key's subscription. Safe to call for a key that has none. */
  protected release(id: string): void {
    this.#subscriptions.get(id)?.();
    this.#subscriptions.delete(id);
    // Dropped with the subscription, not kept: a key coming back from a page
    // flip needs its first draw sent even if it matches what it last showed.
    this.#lastImage.delete(id);
  }

  #rebind(id: string, settings: S, setImage: (image: string) => void): void {
    this.release(id);
    const dedupe = (image: string) => {
      if (this.#lastImage.get(id) === image) return;
      this.#lastImage.set(id, image);
      setImage(image);
    };
    this.#subscriptions.set(id, this.bind(settings, dedupe, this.#titles.get(id) ?? ""));
  }
}
