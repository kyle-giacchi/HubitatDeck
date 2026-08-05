export type DeviceId = string;

export type Device = {
  id: DeviceId;
  /** Driver name, e.g. "Generic Zigbee Dimmer". */
  name: string;
  /** User-assigned label, e.g. "Kitchen Light". Falls back to name. */
  label: string;
  /** Hubitat room, e.g. "Kitchen". Empty when the device is unassigned, or on
   *  hub firmware that predates rooms — the dropdown falls back to a flat list. */
  room: string;
  capabilities: string[];
  commands: string[];
  attributes: Record<string, string | number | null>;
};

/** One declared argument of a Hubitat command, from `/devices/{id}/commands`.
 *  `type` is Hubitat's own token: NUMBER, STRING, ENUM, JSON_OBJECT, COLOR_MAP,
 *  DATE. It carries no range and no enum values — see DeviceDetails.enums. */
export type CommandArgSpec = { name: string; type: string; required: boolean };

export type CommandInfo = { command: string; args: CommandArgSpec[] };

/** The per-device metadata the bulk device list cannot supply: what each command
 *  takes, and which values each enum attribute accepts. Fetched lazily for the
 *  device open in the property inspector, never for the whole list. */
export type DeviceDetails = {
  commands: CommandInfo[];
  /** Attribute name -> allowed values, from the `/devices/{id}` array shape. */
  enums: Record<string, string[]>;
};

export type HubEvent = {
  source: string;
  name: string;
  value: string;
  deviceId?: DeviceId;
};

export type ConnectionStatus =
  | "unconfigured"
  | "connecting"
  | "online"
  | "offline"
  | "unauthorized";

export type GlobalSettings = {
  apiUrl?: string;
  accessToken?: string;
  /** Ring colour for a value-less device (no switch/lock/level/hue/shade,
   *  e.g. a bare button) whose Ring setting is left on "Default". Devices with
   *  a real signal keep their own per-attribute colours regardless of this. */
  defaultOnStateAccentColor?: string;
};
