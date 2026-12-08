import streamDeck from "@elgato/streamdeck";

import { HubitatAuthError, HubitatClient, isCloudUrl, isValidApiUrl, type Mode } from "./client";
import { commandsFor } from "./commands";
import { backoffDelay, EventSocket } from "./events";
import { setThresholdTuning } from "../render/style";
import { DeviceStore } from "./store";
import type { ConnectionStatus, Device, DeviceDetails, DeviceId, GlobalSettings } from "./types";

export const CLOUD_POLL_MS = 30_000;

/** Mode list changes only when the user edits modes in Hubitat, but it is read
 *  on every property-inspector settings change and again on every key press
 *  (validate). Cache it so those do not each become a hub request. */
export const MODES_TTL_MS = 60_000;

/** Attributes a command is expected to change, applied locally so the key
 *  updates immediately instead of waiting for the socket to echo back. */
const OPTIMISTIC: Record<string, { attribute: string; value?: string | number }> = {
  on: { attribute: "switch", value: "on" },
  off: { attribute: "switch", value: "off" },
  lock: { attribute: "lock", value: "locked" },
  unlock: { attribute: "lock", value: "unlocked" },
  setLevel: { attribute: "level" },
  setColorTemperature: { attribute: "colorTemperature" },
  setHue: { attribute: "hue" },
  setSaturation: { attribute: "saturation" },
};

/** Every hub call below swallows its failure so one bad request cannot take the
 *  deck down with it. That is right for the key and wrong for the log: without
 *  this, DNS failure, timeout, a rejected token and a 500 all collapse into the
 *  same silent `offline`. `client.ts` already builds the message; this is only
 *  what stops it being discarded. */
function logFailure(what: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  // HubitatUnreachableError carries the underlying fetch failure as `cause` —
  // the only place "getaddrinfo ENOTFOUND" vs "timeout" survives.
  const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
  streamDeck.logger.warn(`[hubitat] ${what} failed: ${message}${cause}`);
}

export class Hub {
  #client: HubitatClient | undefined;
  #socket: EventSocket | undefined;
  #poll: ReturnType<typeof setInterval> | undefined;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #retryAttempt = 0;
  #status: ConnectionStatus = "unconfigured";
  // Bumped by dispose() so an in-flight configure()/#refresh() from a
  // superseded call can tell it no longer owns the hub and bail instead of
  // clobbering whatever the newer call set up.
  #generation = 0;
  #credentials: string | undefined;
  /** What configure() last ran with, so reconnect() can run it again. */
  #settings: GlobalSettings = {};
  #defaultOnStateAccentColor: string | undefined;
  #temperatureUnit: "F" | "C" | undefined;
  /** The tuning as last applied, serialised — see `configure`. */
  #thresholds = "{}";
  #modes: { at: number; value: Mode[] } | undefined;
  readonly #store = new DeviceStore();
  /** Bound keys, to redraw when a global render setting changes. Neither a
   *  device event nor a status change fires for one, so without this a key
   *  keeps drawing the old colour or scale until it next appears. */
  readonly #renderListeners = new Set<() => void>();
  /** Per-device command/enum metadata. `null` records a failed fetch: this is
   *  read on every property-inspector settings change, and the panel writes
   *  settings as the user types, so an uncached failure means two requests per
   *  keystroke to a hub that has already refused. Cleared by refresh()/dispose(). */
  readonly #details = new Map<DeviceId, DeviceDetails | null>();
  readonly #statusListeners = new Set<(status: ConnectionStatus) => void>();

  get status(): ConnectionStatus {
    return this.#status;
  }

  get defaultOnStateAccentColor(): string | undefined {
    return this.#defaultOnStateAccentColor;
  }

  /**
   * The user's temperature-scale override, or `undefined` to take the hub's
   * word for it. Deliberately not resolved against what a device reported —
   * that is the render layer's to combine (see `DeviceKey.iconOptions`), and
   * resolving it here would point `hubitat/` at `render/`.
   *
   * It is an override rather than a plain setting because a driver that reports
   * Celsius on a hub the user has set to Fahrenheit is a real configuration,
   * and only the user can say which of the two is lying.
   */
  get temperatureUnitOverride(): "F" | "C" | undefined {
    return this.#temperatureUnit;
  }

  async configure(settings: GlobalSettings): Promise<void> {
    this.#settings = settings;
    const { apiUrl, accessToken, defaultOnStateAccentColor } = settings;
    // Read regardless of whether the credentials dedupe below returns early —
    // a colour-only save must not need a no-op credential re-save to land.
    // Every bound key already has its options baked in from its own last
    // bind, so a colour-only save needs its own push to reach them — device
    // and status events don't fire for it.
    const temperatureUnit = settings.temperatureUnit || undefined;
    // Compared as text because it is a nested object the panel rewrites whole
    // on every colour drag; the equality that matters is "does any key draw
    // differently now", not object identity.
    const thresholds = JSON.stringify(settings.thresholds ?? {});
    if (
      defaultOnStateAccentColor !== this.#defaultOnStateAccentColor ||
      temperatureUnit !== this.#temperatureUnit ||
      thresholds !== this.#thresholds
    ) {
      this.#defaultOnStateAccentColor = defaultOnStateAccentColor;
      this.#temperatureUnit = temperatureUnit;
      this.#thresholds = thresholds;
      setThresholdTuning(settings.thresholds);
      for (const listener of this.#renderListeners) listener();
    }

    // Stream Deck broadcasts didReceiveGlobalSettings on every write, and the
    // property inspector writes as the user types. Reconfiguring drops the
    // event socket and re-reads every device, so only do it when the
    // credentials actually changed. "unauthorized" is exempt: nothing is
    // running in that state, so re-saving the same token is a free retry.
    const credentials = `${apiUrl}\n${accessToken}`;
    if (this.#client && credentials === this.#credentials && this.#status !== "unauthorized") {
      return;
    }

    this.dispose();
    this.#credentials = credentials;
    const generation = this.#generation;

    // A URL that cannot be parsed is a setup mistake, not an outage: `client.host`
    // and `isCloudUrl` both throw on one, out of an async handler nothing catches.
    // Report it as "not set up" rather than crashing or retrying forever.
    if (!apiUrl || !accessToken || !isValidApiUrl(apiUrl)) {
      this.#setStatus("unconfigured");
      return;
    }

    const client = new HubitatClient(apiUrl, accessToken);
    this.#client = client;
    this.#retryAttempt = 0;
    this.#setStatus("connecting");

    await this.#start(apiUrl, client, generation);
  }

  /** Loads the device list and, once it lands, starts the transport that keeps
   *  it live. Reschedules itself with the event socket's backoff while the hub
   *  is merely unreachable — Stream Deck routinely launches before the network
   *  is up, and a hub reboot takes ~90s — so state restores without the user
   *  re-saving settings. An auth failure is terminal: a bad token never heals. */
  async #start(apiUrl: string, client: HubitatClient, generation: number): Promise<void> {
    const loaded = await this.#refresh(generation);
    if (generation !== this.#generation) return; // superseded while awaiting
    if (!loaded) {
      if (this.#status === "offline") {
        this.#retryTimer = setTimeout(
          () => void this.#start(apiUrl, client, generation),
          backoffDelay(this.#retryAttempt++),
        );
      }
      return;
    }

    if (isCloudUrl(apiUrl)) {
      // No local event socket over cloud; fall back to polling.
      this.#poll = setInterval(() => void this.#refresh(generation), CLOUD_POLL_MS);
      return;
    }

    // The socket has no replay, so everything the hub changed while it was down
    // is only recoverable by re-reading every device on each *re*-connect. The
    // first open is already covered by the #refresh() above.
    let opened = false;
    const socket = new EventSocket({
      host: client.host,
      onEvent: (event) => this.#store.applyEvent(event),
      onStatus: (status) => {
        if (generation !== this.#generation) return; // socket outlived its configure()
        if (this.#status === "unauthorized") return;
        if (status === "online") {
          if (opened) void this.#refresh(generation);
          opened = true;
        }
        this.#setStatus(status);
      },
    });
    this.#socket = socket;
    socket.start();
  }

  /** Returns false when the refresh failed or was superseded. Sets status as a side effect. */
  async #refresh(generation: number): Promise<boolean> {
    if (generation !== this.#generation || !this.#client) return false;
    try {
      const devices = await this.#client.listDevices();
      if (generation !== this.#generation) return false; // superseded while awaiting
      // An older overlapping #refresh() can resolve after a newer one already
      // saw a 401 and set unauthorized; don't let its stale 200 clear that.
      if (this.#status === "unauthorized") return false;
      this.#store.replaceAll(devices);
      this.#setStatus("online");
      return true;
    } catch (error) {
      if (generation !== this.#generation) return false; // superseded while awaiting
      logFailure("device list refresh", error);
      if (error instanceof HubitatAuthError) {
        // Auth failure is terminal: stop the cloud poll too, or it keeps
        // hammering the hub with a known-bad token every 30s forever.
        this.#clearPoll();
        this.#setStatus("unauthorized");
      } else {
        this.#setStatus("offline");
      }
      return false;
    }
  }

  /** Re-reads the device and mode lists on demand. configure() deliberately
   *  does nothing when the credentials are unchanged, so a device or mode added
   *  in Hubitat is otherwise invisible until the user re-saves their token —
   *  this is what the property inspector's refresh button calls. */
  async refresh(): Promise<void> {
    this.#modes = undefined;
    this.#details.clear();
    await this.#refresh(this.#generation);
  }

  /** Tears the connection down and builds it again from the same settings.
   *  After the PC sleeps, the event socket can be left half-open: no close
   *  ever fires, status stays online, and every key freezes on pre-sleep
   *  state. Only a fresh socket and a re-read of the device list recover it. */
  async reconnect(): Promise<void> {
    if (!this.#client) return; // nothing was running, so nothing to restore
    this.#credentials = undefined; // defeats configure()'s unchanged-credentials dedupe
    await this.configure(this.#settings);
  }

  device(id: DeviceId): Device | undefined {
    return this.#store.get(id);
  }

  devices(): Device[] {
    return this.#store.all();
  }

  cachedDeviceDetails(id: DeviceId): DeviceDetails | undefined {
    return this.#details.get(id) ?? undefined;
  }

  /** Never rejects. `undefined` means "no answer available" — the caller falls
   *  back to what the bulk device list already told it. */
  async deviceDetails(id: DeviceId): Promise<DeviceDetails | undefined> {
    const cached = this.#details.get(id);
    if (cached !== undefined) return cached ?? undefined;
    if (!this.#client) return undefined;

    const generation = this.#generation;
    const value = await this.#client.deviceDetails(id).catch((error: unknown) => {
      logFailure(`device details for ${id}`, error);
      return null;
    });
    // A dispose()/configure() while the fetch was in flight means this answer
    // belongs to a hub that is no longer ours; return it, but do not cache it.
    if (generation === this.#generation) this.#details.set(id, value);
    return value ?? undefined;
  }

  subscribe(
    id: DeviceId,
    listener: (device: Device | undefined, status: ConnectionStatus) => void,
  ): () => void {
    const unsubDevice = this.#store.subscribe(id, (device) => listener(device, this.#status));
    const unsubStatus = this.onStatus((status) => listener(this.#store.get(id), status));
    const redraw = () => listener(this.#store.get(id), this.#status);
    this.#renderListeners.add(redraw);
    return () => {
      unsubDevice();
      unsubStatus();
      this.#renderListeners.delete(redraw);
    };
  }

  onStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  async send(id: DeviceId, command: string, value?: string | number): Promise<boolean> {
    if (!this.#client || this.#status === "unauthorized" || this.#status === "unconfigured") {
      return false;
    }
    // The staleness guard from ADR-0002: does this device still report this
    // command. One check here covers every caller, instead of each deciding
    // it — or not — on its own.
    const device = this.#store.get(id);
    if (!device || !commandsFor(device).includes(command)) return false;

    const generation = this.#generation;
    try {
      await this.#client.sendCommand(id, command, value);
    } catch (error) {
      logFailure(`command ${command} on device ${id}`, error);
      if (generation === this.#generation && error instanceof HubitatAuthError) {
        this.#clearPoll();
        this.#setStatus("unauthorized");
      }
      // A transient send failure does not mean the hub is down: the socket
      // (or the poll loop) is the source of truth for connectivity status,
      // and it will report offline itself if the hub is really unreachable.
      return false;
    }
    if (generation !== this.#generation) return false; // dispose()/configure() ran while the command was in flight

    const optimistic = OPTIMISTIC[command];
    if (optimistic) {
      const applied = optimistic.value ?? value;
      if (applied !== undefined) {
        this.#store.applyEvent({
          source: "LOCAL",
          name: optimistic.attribute,
          value: String(applied),
          deviceId: id,
        });
      }
    }
    return true;
  }

  async modes(): Promise<Mode[]> {
    if (!this.#client) return [];
    if (this.#modes && Date.now() - this.#modes.at < MODES_TTL_MS) return this.#modes.value;
    const value = await this.#client.listModes().catch((error: unknown) => {
      logFailure("mode list", error);
      return [] as Mode[];
    });
    // Don't cache a failure: the next caller should retry, not wait out the TTL.
    if (value.length > 0) this.#modes = { at: Date.now(), value };
    return value;
  }

  async setMode(id: string): Promise<boolean> {
    if (!this.#client) return false;
    return await this.#client.setMode(id).then(
      () => true,
      (error: unknown) => {
        logFailure(`set mode ${id}`, error);
        return false;
      },
    );
  }

  async hsm(): Promise<string> {
    if (!this.#client) return "unknown";
    return await this.#client.getHsm().catch((error: unknown) => {
      logFailure("HSM state", error);
      return "unknown";
    });
  }

  async setHsm(state: string): Promise<boolean> {
    if (!this.#client) return false;
    return await this.#client.setHsm(state).then(
      () => true,
      (error: unknown) => {
        logFailure(`set HSM to ${state}`, error);
        return false;
      },
    );
  }

  dispose(): void {
    this.#generation++; // invalidate any in-flight configure()/#refresh()
    this.#socket?.stop();
    this.#socket = undefined;
    this.#clearPoll();
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    this.#client = undefined;
    this.#credentials = undefined;
    this.#modes = undefined;
    this.#details.clear();
  }

  #clearPoll(): void {
    clearInterval(this.#poll);
    this.#poll = undefined;
  }

  #setStatus(status: ConnectionStatus): void {
    if (this.#status === status) return;
    this.#status = status;
    // One throwing listener must not stop the rest from hearing about it, the
    // way DeviceStore#notify already guarantees for device updates — and must
    // not escape into #refresh's catch, which would read a render failure as
    // the hub going offline.
    for (const listener of this.#statusListeners) {
      try {
        listener(status);
      } catch (error) {
        streamDeck.logger.error("Hub status listener threw:", error);
      }
    }
  }
}

/** Shared across every action. Actions import this, never the client directly. */
export const hub = new Hub();
