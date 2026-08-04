import type { CommandArgSpec, CommandInfo, Device, DeviceDetails, DeviceId } from "./types";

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

/** `new URL` throws on what a user can easily paste — a hostname with a space,
 *  a bare token, an empty box. Everything downstream (`isCloudUrl`, `host`,
 *  the event socket) assumes the URL parses, so check once, up front. */
export function isValidApiUrl(apiUrl: string): boolean {
  try {
    return new URL(normalizeApiUrl(apiUrl)).hostname !== "";
  } catch {
    return false;
  }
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

/** `/devices/all` quotes every value, including numbers ("level":"0"). Keep
 *  numeric attributes numeric, the same rule the event socket uses. */
function attributeValue(v: unknown): string | number | null {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return null;
  const n = Number(v);
  return v !== "" && !Number.isNaN(n) ? n : v;
}

export function parseDevice(raw: unknown): Device {
  const r = asRecord(raw);
  const attributes: Record<string, string | number | null> = {};

  if (Array.isArray(r.attributes)) {
    // /devices/{id}: [{ name, currentValue }, …]
    for (const entry of r.attributes) {
      const a = asRecord(entry);
      if (typeof a.name === "string") attributes[a.name] = attributeValue(a.currentValue);
    }
  } else {
    // /devices/all: { name: currentValue, … } — a different shape for the same
    // data, and the one the device list is built from. Reading only the array
    // form left every device attribute-less until an event happened to arrive.
    for (const [name, value] of Object.entries(asRecord(r.attributes))) {
      // ponytail: Hubitat flattens its own per-attribute metadata into this
      // map. No capability defines an attribute by either name; revisit if one
      // ever does.
      if (name === "dataType" || name === "values") continue;
      attributes[name] = attributeValue(value);
    }
  }

  // Hubitat happily stores a label with surrounding whitespace, and a leading
  // space sorts ahead of every letter — one such device lands at the top of
  // an otherwise alphabetical dropdown. Trim here so nothing downstream has
  // to; it also stops a whitespace-only label from beating the name fallback.
  const name = typeof r.name === "string" ? r.name.trim() : "";
  const label = typeof r.label === "string" ? r.label.trim() : "";

  return {
    id: String(r.id),
    name,
    label: label.length > 0 ? label : name,
    // Optional in the payload: null for an unassigned device, absent entirely
    // on older firmware.
    room: typeof r.room === "string" ? r.room.trim() : "",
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

/** `"NUMBER, Level*"` -> `{ name: "Level", type: "NUMBER", required: true }`.
 *  The trailing `*` is Hubitat's marker for a required argument. */
export function parseArgSpec(raw: unknown): CommandArgSpec | undefined {
  if (typeof raw !== "string") return undefined;
  const [type, name = ""] = raw.split(",").map((part) => part.trim());
  if (!type) return undefined;
  return {
    name: name.replace(/\*$/, "").trim(),
    type: type.toUpperCase(),
    required: name.endsWith("*"),
  };
}

export function parseCommands(raw: unknown): CommandInfo[] {
  return (Array.isArray(raw) ? raw : []).flatMap((entry) => {
    const r = asRecord(entry);
    if (typeof r.command !== "string") return [];
    const args = (Array.isArray(r.type) ? r.type : [])
      .map(parseArgSpec)
      .filter((a): a is CommandArgSpec => a !== undefined);
    return [{ command: r.command, args }];
  });
}

/** Enum values live only on the `/devices/{id}` array attribute shape. The
 *  `/devices/all` map shape flattens `dataType`/`values` in as sibling keys
 *  belonging to no attribute — see the note in `parseDevice`. */
export function parseEnums(raw: unknown): Record<string, string[]> {
  const r = asRecord(raw);
  if (!Array.isArray(r.attributes)) return {};

  const enums: Record<string, string[]> = {};
  for (const entry of r.attributes) {
    const a = asRecord(entry);
    if (typeof a.name !== "string" || !Array.isArray(a.values)) continue;
    const values = a.values.filter((v): v is string => typeof v === "string");
    if (values.length > 0) enums[a.name] = values;
  }
  return enums;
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

  /** The per-device metadata the bulk list cannot carry. Two requests, issued
   *  together, only ever for the device open in the property inspector — never
   *  for the whole device list. */
  async deviceDetails(id: DeviceId): Promise<DeviceDetails> {
    const encoded = encodeURIComponent(id);
    const [commands, device] = await Promise.all([
      this.#get(`/devices/${encoded}/commands`),
      this.#get(`/devices/${encoded}`),
    ]);
    return { commands: parseCommands(commands), enums: parseEnums(device) };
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
