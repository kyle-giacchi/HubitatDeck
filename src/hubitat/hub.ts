import streamDeck from "@elgato/streamdeck";

import { HubitatAuthError, HubitatClient, isCloudUrl, isValidApiUrl, type Mode } from "./client";
import { commandsFor } from "./commands";
import { backoffDelay, EventSocket } from "./events";
import { setThresholdTuning } from "../render/style";
import { DeviceStore } from "./store";
import type { ConnectionStatus, Device, DeviceDetails, DeviceId, GlobalSettings, HubEvent } from "./types";

export const CLOUD_POLL_MS = 30_000;

/** Mode list changes only when the user edits modes in Hubitat, but it is read
 *  on every property-inspector settings change and again on every key press
 *  (validate). Cache it so those do not each become a hub request. */
export const MODES_TTL_MS = 60_000;

type Optimistic = (value: string | number | undefined) => [attribute: string, value: string | number][];

/** One command, one attribute: a fixed value, or the command's own argument. */
const sets =
  (attribute: string, fixed?: string): Optimistic =>
  (value) => {
    const applied = fixed ?? value;
    return applied === undefined ? [] : [[attribute, applied]];
  };

/** setColor's argument is the Hubitat map device-control builds,
 *  `{"hue":..,"saturation":..,"level":..}`. Anything else changes nothing here. */
const setsColor: Optimistic = (value) => {
  try {
    const map = JSON.parse(String(value)) as Record<string, unknown>;
    const out: [string, string | number][] = [["colorMode", "RGB"]];
    for (const name of ["hue", "saturation", "level"]) {
      if (typeof map[name] === "number") out.push([name, map[name]]);
    }
    return out.length > 1 ? out : [];
  } catch {
    return [];
  }
};

/** Attributes a command is expected to change, applied locally so the key
 *  updates immediately instead of waiting for the socket to echo back. */
const OPTIMISTIC: Record<string, Optimistic> = {
  on: sets("switch", "on"),
  off: sets("switch", "off"),
  lock: sets("lock", "locked"),
  unlock: sets("lock", "unlocked"),
  setLevel: sets("level"),
  setColor: setsColor,
  setColorTemperature: (value) =>
    value === undefined ? [] : [["colorTemperature", value], ["colorMode", "CT"]],
  // Hue and saturation only mean anything in RGB mode; leave a CT bulb in CT and the ring keeps the old colour.
  setHue: (value) => (value === undefined ? [] : [["hue", value], ["colorMode", "RGB"]]),
  setSaturation: (value) => (value === undefined ? [] : [["saturation", value], ["colorMode", "RGB"]]),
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
  #socketOpen = false;
  /** Background reads that are currently failing, so each is logged once. */
  readonly #warned = new Set<string>();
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
  /** Hub-wide state with no device behind it: the active mode's name and HSM's
   *  status (armedAway, disarmed, ...). From LOCATION socket events and seeded
   *  by every #refresh(); `undefined` until first known. */
  #mode: string | undefined;
  #hsmStatus: string | undefined;
  readonly #locationListeners = new Set<() => void>();

  get currentMode(): string | undefined {
    return this.#mode;
  }

  get hsmStatus(): string | undefined {
    return this.#hsmStatus;
  }

  /** Name for a mode id from the last mode list, ignoring the TTL — the list
   *  only changes when the user edits modes, and refresh() reloads it. */
  modeName(id: string): string | undefined {
    return this.#modes?.value.find((m) => m.id === id)?.name;
  }

  /** True only once a mode list has loaded and `id` is not in it. */
  isMissingMode(id: string): boolean {
    return this.#modes !== undefined && this.modeName(id) === undefined;
  }

  onLocation(listener: () => void): () => void {
    this.#locationListeners.add(listener);
    return () => this.#locationListeners.delete(listener);
  }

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

    // A different hub: its devices must not be drawn, or commanded, as this one's.
    // `undefined` is first run or reconnect(), where the old state is still right.
    const switched = this.#credentials !== undefined && this.#credentials !== credentials;
    this.dispose();
    this.#credentials = credentials;
    const generation = this.#generation;

    // A URL that cannot be parsed is a setup mistake, not an outage: `client.host`
    // and `isCloudUrl` both throw on one, out of an async handler nothing catches.
    // Report it as "not set up" rather than crashing or retrying forever.
    if (!apiUrl || !accessToken || !isValidApiUrl(apiUrl)) {
      this.#setStatus("unconfigured");
      if (switched) this.#store.replaceAll([]);
      return;
    }

    const client = new HubitatClient(apiUrl, accessToken);
    this.#client = client;
    this.#retryAttempt = 0;
    this.#setStatus("connecting");
    if (switched) this.#store.replaceAll([]);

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
    this.#retryAttempt = 0;

    if (isCloudUrl(apiUrl)) {
      // No local event socket over cloud; fall back to polling.
      this.#poll = setInterval(() => void this.#refresh(generation), CLOUD_POLL_MS);
      return;
    }

    // Mode edits send no event, so re-read the list: otherwise a deleted or
    // renamed mode stays cached until the socket next reconnects.
    this.#poll = setInterval(() => void this.#loadModes(), MODES_TTL_MS);

    // The socket has no replay, so everything the hub changed while it was down
    // is only recoverable by re-reading every device on each *re*-connect. The
    // first open is already covered by the #refresh() above.
    let opened = false;
    const socket = new EventSocket({
      host: client.host,
      onEvent: (event) => {
        if (event.source === "LOCATION") this.#applyLocationEvent(event);
        else this.#store.applyEvent(event);
      },
      onStatus: (status) => {
        if (generation !== this.#generation) return; // socket outlived its configure()
        if (this.#status === "unauthorized") return;
        this.#socketOpen = status === "online";
        clearTimeout(this.#retryTimer);
        this.#setStatus(status);
        if (status === "online") {
          if (opened) void this.#resync(generation);
          opened = true;
        }
      },
    });
    this.#socket = socket;
    socket.start();
  }

  /** A re-read while the socket is up. The socket only reports its own state, so
   *  a failed read would otherwise leave keys offline until the socket drops. */
  async #resync(generation: number): Promise<void> {
    clearTimeout(this.#retryTimer);
    if (await this.#refresh(generation)) {
      this.#retryAttempt = 0;
      return;
    }
    if (generation !== this.#generation || this.#status !== "offline" || !this.#socketOpen) return;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => void this.#resync(generation), backoffDelay(this.#retryAttempt++));
  }

  /** Returns false when the refresh failed or was superseded. Sets status as a side effect. */
  async #refresh(generation: number): Promise<boolean> {
    if (generation !== this.#generation || !this.#client) return false;
    // All three in parallel: one round trip on connect and every cloud poll,
    // not two. Mode and HSM are read before going online, so a Hub Control
    // key's first lit draw is already right. Neither failure fails the
    // refresh: HSM may simply not be set up. They are logged only once the
    // device list has landed, so an unreachable hub is one warning, not three.
    const client = this.#client;
    const location = Promise.allSettled([client.listModes(), client.getHsm()]);
    try {
      const devices = await client.listDevices();
      const [modes, hsm] = await location;
      if (generation !== this.#generation) return false; // superseded while awaiting
      // An older overlapping #refresh() can resolve after a newer one already
      // saw a 401 and set unauthorized; don't let its stale 200 clear that.
      if (this.#status === "unauthorized") return false;
      const list = this.#settled("mode list", modes);
      const state = this.#settled("HSM state", hsm);
      const changed = list?.length ? this.#setModes(list) : false;
      this.#setLocation(
        list?.find((m) => m.active)?.name ?? this.#mode,
        state && state !== "unknown" ? state : this.#hsmStatus,
        changed,
      );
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
    this.#details.clear();
    if (this.#socketOpen) await this.#resync(this.#generation);
    else await this.#refresh(this.#generation);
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
    // The staleness guard from ADR-0002: does this device still report this
    // command. One check here covers every caller, instead of each deciding
    // it — or not — on its own.
    const device = this.#store.get(id);
    if (!device || !commandsFor(device).includes(command)) return false;

    const argument = value === "" ? undefined : value; // a blank box is no argument
    const sent = await this.#write(`command ${command} on device ${id}`, (client) =>
      client.sendCommand(id, command, argument),
    );
    if (!sent) return false;

    for (const [attribute, applied] of OPTIMISTIC[command]?.(argument) ?? []) {
      this.#store.applyEvent({ source: "LOCAL", name: attribute, value: String(applied), deviceId: id });
    }
    return true;
  }

  async modes(): Promise<Mode[]> {
    if (this.#modes && Date.now() - this.#modes.at < MODES_TTL_MS) return this.#modes.value;
    return await this.#loadModes();
  }

  async setMode(id: string): Promise<boolean> {
    return await this.#write(`set mode ${id}`, (client) => client.setMode(id));
  }

  async hsm(): Promise<string> {
    // Tracked from the socket and every refresh, so the panel's per-keystroke
    // settings pushes do not each become a hub request.
    if (this.#hsmStatus) return this.#hsmStatus;
    if (!this.#client) return "unknown";
    return await this.#client.getHsm().catch((error: unknown) => {
      logFailure("HSM state", error);
      return "unknown";
    });
  }

  async setHsm(state: string): Promise<boolean> {
    return await this.#write(`set HSM to ${state}`, (client) => client.setHsm(state));
  }

  /** Every command to the hub goes through here, so a rejected token is
   *  reported the same way whichever key found it. False when it failed, or
   *  when dispose()/configure() ran while it was in flight. */
  async #write(what: string, request: (client: HubitatClient) => Promise<void>): Promise<boolean> {
    if (!this.#client || this.#status === "unauthorized" || this.#status === "unconfigured") {
      return false;
    }
    const generation = this.#generation;
    try {
      await request(this.#client);
    } catch (error) {
      logFailure(what, error);
      if (generation === this.#generation && error instanceof HubitatAuthError) {
        this.#clearPoll();
        this.#setStatus("unauthorized");
      }
      // A transient failure does not mean the hub is down: the socket (or the
      // poll loop) is the source of truth for connectivity status.
      return false;
    }
    return generation === this.#generation;
  }

  async #loadModes(): Promise<Mode[]> {
    if (!this.#client) return [];
    const generation = this.#generation;
    try {
      const value = await this.#client.listModes();
      // Don't cache a failure: the next caller should retry, not wait out the TTL.
      if (generation === this.#generation && value.length > 0) {
        this.#warned.delete("mode list");
        const changed = this.#setModes(value);
        this.#setLocation(value.find((m) => m.active)?.name ?? this.#mode, this.#hsmStatus, changed);
      }
      return value;
    } catch (error) {
      if (generation === this.#generation) this.#warnOnce("mode list", error);
      return [];
    }
  }

  /** Returns whether any mode was added, removed or renamed. */
  #setModes(value: Mode[]): boolean {
    const names = (modes: Mode[]) => JSON.stringify(modes.map((m) => [m.id, m.name]));
    const changed = !this.#modes || names(this.#modes.value) !== names(value);
    this.#modes = { at: Date.now(), value };
    return changed;
  }

  #settled<T>(what: string, result: PromiseSettledResult<T>): T | undefined {
    if (result.status === "rejected") {
      this.#warnOnce(what, result.reason);
      return undefined;
    }
    this.#warned.delete(what);
    return result.value;
  }

  /** For reads that repeat on a timer: a hub without HSM would otherwise warn
   *  on every cloud poll, forever. */
  #warnOnce(what: string, error: unknown): void {
    if (this.#warned.has(what)) return;
    this.#warned.add(what);
    logFailure(what, error);
  }

  dispose(): void {
    this.#generation++; // invalidate any in-flight configure()/#refresh()
    this.#socket?.stop();
    this.#socket = undefined;
    this.#clearPoll();
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    this.#socketOpen = false;
    this.#warned.clear();
    this.#client = undefined;
    this.#credentials = undefined;
    this.#modes = undefined;
    this.#mode = undefined;
    this.#hsmStatus = undefined;
    this.#details.clear();
  }

  #applyLocationEvent(event: HubEvent): void {
    if (event.name === "mode") this.#setLocation(event.value, this.#hsmStatus);
    else if (event.name === "hsmStatus") this.#setLocation(this.#mode, event.value);
  }

  /** `force` redraws when the mode list changed but the current state did not. */
  #setLocation(mode: string | undefined, hsmStatus: string | undefined, force = false): void {
    if (!force && mode === this.#mode && hsmStatus === this.#hsmStatus) return;
    this.#mode = mode;
    this.#hsmStatus = hsmStatus;
    for (const listener of this.#locationListeners) {
      try {
        listener();
      } catch (error) {
        streamDeck.logger.error("Hub location listener threw:", error);
      }
    }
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
