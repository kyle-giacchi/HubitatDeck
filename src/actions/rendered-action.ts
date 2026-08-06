import streamDeck, {
  SingletonAction,
  type DidReceiveSettingsEvent,
  type SendToPluginEvent,
  type TitleParametersDidChangeEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";

import { hub } from "../hubitat/hub";
import type { Device } from "../hubitat/types";
import { GLYPH_OPTIONS, primaryAttributeFor } from "../render/glyph";
import { deviceIconState, renderIcon, type IconOptions } from "../render/icon";
import { keyControls, temperatureUnitFrom, TUNABLE_LADDERS } from "../render/style";
import { CLEAR_ICON, OPTION_REQUESTS, type PanelBody } from "./panel";

/** The settings every key shares: what it points at, and how it is drawn.
 *  Each action's own type extends this with the fields only it uses. */
export type KeySettings = {
  deviceId?: string;
  customIcon?: string;
  iconStyle?: string;
  accentStyle?: string;
  accentColor?: string;
  borderStyle?: string;
  gaugeStyle?: string;
  gaugeColor?: string;
  textStyle?: string;
  textSize?: number;
};

/** The part of a Stream Deck action `sendOptions` is allowed to touch: read the
 *  settings, and prune a stale one. */
export type PanelAction<S> = {
  getSettings(): Promise<S>;
  setSettings(settings: S): Promise<void>;
};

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
    // The panel never sees its own setSettings, so a select whose contents
    // depend on another select can only be refreshed from here.
    void this.sendOptions?.(ev.action, ev.payload.settings);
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
   * The option lists this action's panel needs, pushed with `push`.
   *
   * Called on every settings change and on the panel's own request — the base
   * class owns both, so an action states only what it sends. Leave it
   * undefined for a key whose panel asks for nothing.
   */
  protected sendOptions?(action: PanelAction<S>, settings: S): Promise<void>;

  /**
   * The panel events every action answers the same way, because they come from
   * the shared first-run block (`ui/setup.js`) that all panels inject.
   */
  override async onSendToPlugin(ev: SendToPluginEvent<{ event?: string }, S>): Promise<void> {
    const event = ev.payload?.event ?? "";

    if (event === CLEAR_ICON) {
      // Has to be the plugin's write, not the panel's: a property inspector
      // never sees its own setSettings, so a panel-side clear would leave
      // sdpi-file still displaying the file it just discarded.
      const settings = await ev.action.getSettings();
      // "" rather than undefined so the component receives an explicit empty
      // value and falls back to its placeholder. The write comes back as
      // didReceiveSettings, which re-pushes the options.
      // Every settings type this base class serves carries customIcon; the cast
      // is the price of not constraining S to spell that out.
      await ev.action.setSettings({ ...settings, customIcon: "" } as S);
      return;
    }

    if (!(OPTION_REQUESTS as readonly string[]).includes(event)) return;
    if (event === "refresh") await hub.refresh();
    await this.sendOptions?.(ev.action, await ev.action.getSettings());
  }

  /**
   * Send the panel its option lists, with the three keys every panel reads
   * — status, the settings it can't see itself, and the key's own preview —
   * filled in here rather than at each call site.
   */
  protected async push(settings: S, payload: PanelBody): Promise<void> {
    await streamDeck.ui.sendToPropertyInspector({
      status: hub.status,
      settings,
      preview: this.preview(settings),
      // The shared Appearance section is in every panel, so its data is too.
      ladders: TUNABLE_LADDERS,
      // The picker's option list, not the payload's own devices — every
      // "devices" event carries it so the three Icon pickers stay generated.
      ...(payload.event === "devices"
        ? {
            glyphs: GLYPH_OPTIONS,
            // Which Appearance rows this key can actually use — one answer for
            // all of them, so the panel and the renderer cannot disagree row by
            // row. See `keyControls`.
            ...(() => {
              const s = settings as KeySettings & { attribute?: string };
              const device = s.deviceId ? hub.device(s.deviceId) : undefined;
              // The *effective* attribute, the same one `deviceIconState`
              // draws from: on Automatic the key still reads its device's
              // Primary Attribute, so the rows have to be offered for it.
              return keyControls(
                device,
                s.attribute || (device && primaryAttributeFor(device)),
              );
            })(),
          }
        : {}),
      ...payload,
    });
  }

  /**
   * The one press-feedback rule: a checkmark when the hub took it, the alert
   * when it didn't. Decided here because four actions each deciding it is how
   * two of them ended up silent on success.
   */
  protected async feedback(
    action: { showOk(): Promise<void>; showAlert(): Promise<void> },
    ok: boolean,
  ): Promise<void> {
    await (ok ? action.showOk() : action.showAlert());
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

/**
 * A key that draws one device and follows it.
 *
 * Four actions did this identically and drifted: they disagreed on whether the
 * key captions itself and on what an unconfigured key is allowed to be styled
 * with. Those rules live here now, so a fifth action is a `sendOptions` and, at
 * most, an `iconOptions` override.
 */
export abstract class DeviceKey<S extends KeySettings & JsonObject> extends RenderedAction<S> {
  /** The device each visible key was last pointed at, so that pointing it
   *  somewhere else can be told apart from every other settings change. */
  readonly #devices = new Map<string, string>();

  override onWillAppear(ev: WillAppearEvent<S>): void {
    this.#devices.set(ev.action.id, ev.payload.settings.deviceId ?? "");
    super.onWillAppear(ev);
  }

  override onWillDisappear(ev: WillDisappearEvent<S>): void {
    this.#devices.delete(ev.action.id);
    super.onWillDisappear(ev);
  }

  /**
   * Pointing a key at a different device resets everything else about it.
   *
   * Not a courtesy — the leftovers are wrong rather than merely stale. An
   * attribute, a command, a command argument and a glyph all belong to the
   * device they were chosen for, and a lock's "Unlocked" icon on a key now
   * watching a thermometer is a setting no user would have picked. Keeping the
   * device is the whole point; keeping anything else means the user has to find
   * and undo it.
   */
  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<S>): void {
    const previous = this.#devices.get(ev.action.id);
    const current = ev.payload.settings.deviceId ?? "";
    this.#devices.set(ev.action.id, current);

    // Only a real switch. `undefined` is a key we have not seen appear, and ""
    // is a key being configured for the first time — neither has anything to
    // clear, and clearing on the first pick would wipe a duplicated key.
    if (previous !== undefined && previous !== "" && previous !== current) {
      // The write returns as another didReceiveSettings, which rebinds and
      // re-pushes: drawing the half-reset settings first would flash the old
      // device's icon on the new device's key.
      void ev.action.setSettings({ deviceId: current } as S);
      return;
    }

    super.onDidReceiveSettings(ev);
  }

  /**
   * How this key's settings map to draw options. The default is the styling
   * every device key offers; override to add the fields only one action has
   * (`attribute`) or to change a default (`iconStyle`), calling `super` for the
   * rest.
   */
  protected iconOptions(settings: S, title: string): IconOptions {
    return {
      // The user's title wins the bottom strip when they've typed one — the
      // caption would draw over it.
      showName: title.trim() === "",
      customIcon: settings.customIcon,
      iconStyle: settings.iconStyle,
      accentStyle: settings.accentStyle,
      accentColor: settings.accentColor,
      borderStyle: settings.borderStyle,
      defaultAccentColor: hub.defaultOnStateAccentColor,
      // Override first, then whatever this device's own events declared, then
      // Fahrenheit (accentFor's default). Read here rather than captured, for
      // the same reason as defaultAccentColor: neither fires a device event.
      temperatureUnit:
        hub.temperatureUnitOverride ??
        temperatureUnitFrom(
          settings.deviceId ? hub.device(settings.deviceId)?.units?.temperature : undefined,
        ),
      gaugeStyle: settings.gaugeStyle,
      gaugeColor: settings.gaugeColor,
      textStyle: settings.textStyle,
      // Coerced once: the panel writes strings, and a blank box must mean
      // "default", not 0.
      textSize: Number(settings.textSize) || undefined,
    };
  }

  /** What makes this key configured, beyond having a device. Nothing does at
   *  present; override where a device alone is not enough. */
  protected configured(settings: S): boolean {
    return Boolean(settings.deviceId);
  }

  protected override bind(
    settings: S,
    setImage: (image: string) => void,
    title = "",
  ): () => void {
    if (!settings.deviceId || !this.configured(settings)) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", this.iconOptions(settings, title))));
      return () => {};
    }

    // Recomputed on every draw, not captured once: `defaultAccentColor` comes
    // from the hub and can change under an already-bound key (see hub's
    // accent-colour listeners) without settings changing, so a stale closure
    // here would keep drawing yesterday's colour until the key next appears.
    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, this.iconOptions(settings, title))));

    const unsubscribe = hub.subscribe(settings.deviceId, draw);
    draw(hub.device(settings.deviceId));
    return unsubscribe;
  }
}
