import type { Device, DeviceId, HubEvent } from "./types";

type Listener = (device: Device | undefined) => void;

/** In-memory device state and per-device subscriber registry. No HTTP, no sockets. */
export class DeviceStore {
  readonly #devices = new Map<DeviceId, Device>();
  readonly #listeners = new Map<DeviceId, Set<Listener>>();

  replaceAll(devices: Device[]): void {
    this.#devices.clear();
    for (const device of devices) this.#devices.set(device.id, device);
    for (const id of this.#listeners.keys()) this.#notify(id);
  }

  get(id: DeviceId): Device | undefined {
    return this.#devices.get(id);
  }

  all(): Device[] {
    return [...this.#devices.values()];
  }

  /** Returns true when the event matched a known device and its attribute was updated. */
  applyEvent(event: HubEvent): boolean {
    if (!event.deviceId) return false;
    const device = this.#devices.get(event.deviceId);
    if (!device) return false;

    // The socket sends every value as a string; keep numeric attributes numeric.
    const asNumber = Number(event.value);
    const value = event.value !== "" && !Number.isNaN(asNumber) ? asNumber : event.value;

    device.attributes = { ...device.attributes, [event.name]: value };
    this.#notify(event.deviceId);
    return true;
  }

  subscribe(id: DeviceId, listener: Listener): () => void {
    const set = this.#listeners.get(id) ?? new Set<Listener>();
    set.add(listener);
    this.#listeners.set(id, set);

    return () => {
      const current = this.#listeners.get(id);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.#listeners.delete(id);
    };
  }

  listenerCount(id: DeviceId): number {
    return this.#listeners.get(id)?.size ?? 0;
  }

  /** True if the device's entry still exists in the listener map at all (leak-detection hook). */
  hasSubscribers(id: DeviceId): boolean {
    return this.#listeners.has(id);
  }

  #notify(id: DeviceId): void {
    const device = this.#devices.get(id);
    for (const listener of this.#listeners.get(id) ?? []) {
      try {
        listener(device);
      } catch (error) {
        console.error(`DeviceStore listener for ${id} threw:`, error);
      }
    }
  }
}
