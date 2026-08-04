import type { Device, DeviceId } from "./types";

export type Mode = { id: string; name: string; active: boolean };

export class HubitatAuthError extends Error {}
export class HubitatUnreachableError extends Error {}

/** The Maker API page shows sample URLs, not the base URL, so what users paste
 *  is `http://192.168.1.2/apps/api/229/devices?access_token=…` — or the same
 *  thing with the scheme dropped by the copy. Reduce it to the base. */
export function normalizeApiUrl(apiUrl: string): string {
  const trimmed = apiUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withScheme
    .split(/[?#]/)[0]!
    .replace(/\/(devices|modes|hsm)(\/.*)?$/i, "")
    .replace(/\/+$/, "");
}

/** Cloud endpoints cannot serve the local event socket. */
export function isCloudUrl(apiUrl: string): boolean {
  return new URL(normalizeApiUrl(apiUrl)).hostname.endsWith("hubitat.com");
}

export function hostFromApiUrl(apiUrl: string): string {
  return new URL(apiUrl).host;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

export function parseDevice(raw: unknown): Device {
  const r = asRecord(raw);
  const attributes: Record<string, string | number | null> = {};

  for (const entry of Array.isArray(r.attributes) ? r.attributes : []) {
    const a = asRecord(entry);
    if (typeof a.name === "string") {
      const v = a.currentValue;
      attributes[a.name] = typeof v === "string" || typeof v === "number" ? v : null;
    }
  }

  const name = typeof r.name === "string" ? r.name : "";

  return {
    id: String(r.id),
    name,
    label: typeof r.label === "string" && r.label.length > 0 ? r.label : name,
    // Hubitat mixes objects into this array; keep only the capability names.
    capabilities: (Array.isArray(r.capabilities) ? r.capabilities : []).filter(
      (c): c is string => typeof c === "string",
    ),
    commands: (Array.isArray(r.commands) ? r.commands : [])
      .map((c) => (typeof c === "string" ? c : asRecord(c).command))
      .filter((c): c is string => typeof c === "string"),
    attributes,
  };
}

export class HubitatClient {
  readonly #base: string;
  readonly #token: string;

  constructor(apiUrl: string, accessToken: string) {
    this.#base = normalizeApiUrl(apiUrl);
    this.#token = accessToken;
  }

  get host(): string {
    return hostFromApiUrl(this.#base);
  }

  get isCloud(): boolean {
    return isCloudUrl(this.#base);
  }

  async #get(path: string): Promise<unknown> {
    const url = `${this.#base}${path}?access_token=${encodeURIComponent(this.#token)}`;
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    } catch (cause) {
      // Network failure, DNS failure, or timeout. Never include the url: it carries the token.
      throw new HubitatUnreachableError(`Hubitat did not respond to ${path}`, { cause });
    }
    if (response.status === 401 || response.status === 403) {
      throw new HubitatAuthError(`Hubitat rejected the access token (${response.status})`);
    }
    if (!response.ok) {
      throw new HubitatUnreachableError(`Hubitat returned ${response.status} for ${path}`);
    }
    return await response.json();
  }

  async listDevices(): Promise<Device[]> {
    const body = await this.#get("/devices/all");
    return (Array.isArray(body) ? body : []).map(parseDevice);
  }

  async sendCommand(id: DeviceId, command: string, value?: string | number): Promise<void> {
    const suffix = value === undefined || value === "" ? "" : `/${encodeURIComponent(String(value))}`;
    await this.#get(`/devices/${encodeURIComponent(id)}/${encodeURIComponent(command)}${suffix}`);
  }

  async listModes(): Promise<Mode[]> {
    const body = await this.#get("/modes");
    return (Array.isArray(body) ? body : []).map((m) => {
      const r = asRecord(m);
      return { id: String(r.id), name: String(r.name), active: r.active === true };
    });
  }

  async setMode(id: string): Promise<void> {
    await this.#get(`/modes/${encodeURIComponent(id)}`);
  }

  async getHsm(): Promise<string> {
    const body = asRecord(await this.#get("/hsm"));
    return typeof body.hsm === "string" ? body.hsm : "unknown";
  }

  async setHsm(state: string): Promise<void> {
    await this.#get(`/hsm/${encodeURIComponent(state)}`);
  }
}
