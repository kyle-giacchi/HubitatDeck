import { HubitatAuthError, HubitatClient, isCloudUrl, type Mode } from "./client";
import { backoffDelay, EventSocket } from "./events";
import { DeviceStore } from "./store";
import type { ConnectionStatus, Device, DeviceId, GlobalSettings } from "./types";

export const CLOUD_POLL_MS = 30_000;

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
  readonly #store = new DeviceStore();
  readonly #statusListeners = new Set<(status: ConnectionStatus) => void>();

  get status(): ConnectionStatus {
    return this.#status;
  }

  async configure(settings: GlobalSettings): Promise<void> {
    this.dispose();
    const generation = this.#generation;

    const { apiUrl, accessToken } = settings;
    if (!apiUrl || !accessToken) {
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

  device(id: DeviceId): Device | undefined {
    return this.#store.get(id);
  }

  devices(): Device[] {
    return this.#store.all();
  }

  subscribe(
    id: DeviceId,
    listener: (device: Device | undefined, status: ConnectionStatus) => void,
  ): () => void {
    const unsubDevice = this.#store.subscribe(id, (device) => listener(device, this.#status));
    const unsubStatus = this.onStatus((status) => listener(this.#store.get(id), status));
    return () => {
      unsubDevice();
      unsubStatus();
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
    const generation = this.#generation;
    try {
      await this.#client.sendCommand(id, command, value);
    } catch (error) {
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
    return this.#client ? await this.#client.listModes().catch(() => []) : [];
  }

  async setMode(id: string): Promise<boolean> {
    if (!this.#client) return false;
    return await this.#client.setMode(id).then(
      () => true,
      () => false,
    );
  }

  async hsm(): Promise<string> {
    return this.#client ? await this.#client.getHsm().catch(() => "unknown") : "unknown";
  }

  async setHsm(state: string): Promise<boolean> {
    if (!this.#client) return false;
    return await this.#client.setHsm(state).then(
      () => true,
      () => false,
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
  }

  #clearPoll(): void {
    clearInterval(this.#poll);
    this.#poll = undefined;
  }

  #setStatus(status: ConnectionStatus): void {
    if (this.#status === status) return;
    this.#status = status;
    for (const listener of this.#statusListeners) listener(status);
  }
}

/** Shared across every action. Actions import this, never the client directly. */
export const hub = new Hub();
