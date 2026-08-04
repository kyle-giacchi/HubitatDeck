import { HubitatAuthError, HubitatClient, isCloudUrl, type Mode } from "./client";
import { EventSocket } from "./events";
import { DeviceStore } from "./store";
import type { ConnectionStatus, Device, DeviceId, GlobalSettings } from "./types";

const CLOUD_POLL_MS = 30_000;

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
  #status: ConnectionStatus = "unconfigured";
  readonly #store = new DeviceStore();
  readonly #statusListeners = new Set<(status: ConnectionStatus) => void>();

  get status(): ConnectionStatus {
    return this.#status;
  }

  async configure(settings: GlobalSettings): Promise<void> {
    this.dispose();

    const { apiUrl, accessToken } = settings;
    if (!apiUrl || !accessToken) {
      this.#setStatus("unconfigured");
      return;
    }

    this.#client = new HubitatClient(apiUrl, accessToken);
    this.#setStatus("connecting");

    const loaded = await this.#refresh();
    if (!loaded) return;

    if (isCloudUrl(apiUrl)) {
      // No local event socket over cloud; fall back to polling.
      this.#poll = setInterval(() => void this.#refresh(), CLOUD_POLL_MS);
      return;
    }

    this.#socket = new EventSocket({
      host: this.#client.host,
      onEvent: (event) => this.#store.applyEvent(event),
      onStatus: (status) => {
        if (this.#status === "unauthorized") return;
        this.#setStatus(status === "connecting" ? "connecting" : status);
      },
    });
    this.#socket.start();
  }

  /** Returns false when the refresh failed. Sets status as a side effect. */
  async #refresh(): Promise<boolean> {
    if (!this.#client) return false;
    try {
      this.#store.replaceAll(await this.#client.listDevices());
      if (this.#status !== "online") this.#setStatus("online");
      return true;
    } catch (error) {
      this.#setStatus(error instanceof HubitatAuthError ? "unauthorized" : "offline");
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
    try {
      await this.#client.sendCommand(id, command, value);
    } catch (error) {
      this.#setStatus(error instanceof HubitatAuthError ? "unauthorized" : "offline");
      return false;
    }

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
    this.#socket?.stop();
    this.#socket = undefined;
    clearInterval(this.#poll);
    this.#poll = undefined;
    this.#client = undefined;
  }

  #setStatus(status: ConnectionStatus): void {
    if (this.#status === status) return;
    this.#status = status;
    for (const listener of this.#statusListeners) listener(status);
  }
}

/** Shared across every action. Actions import this, never the client directly. */
export const hub = new Hub();
