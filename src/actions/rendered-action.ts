import {
  SingletonAction,
  type DidReceiveSettingsEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";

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

  /**
   * Draw the key now, and again on every change that affects it.
   *
   * @returns The unsubscribe. Return a no-op when there is nothing to watch,
   * e.g. an unconfigured key that draws once and never changes.
   */
  protected abstract bind(settings: S, setImage: (image: string) => void): () => void;

  override onWillAppear(ev: WillAppearEvent<S>): void {
    this.#rebind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<S>): void {
    this.#rebind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override onWillDisappear(ev: WillDisappearEvent<S>): void {
    this.release(ev.action.id);
  }

  /** Drops the key's subscription. Safe to call for a key that has none. */
  protected release(id: string): void {
    this.#subscriptions.get(id)?.();
    this.#subscriptions.delete(id);
  }

  #rebind(id: string, settings: S, setImage: (image: string) => void): void {
    this.release(id);
    this.#subscriptions.set(id, this.bind(settings, setImage));
  }
}
