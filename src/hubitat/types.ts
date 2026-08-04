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
};
