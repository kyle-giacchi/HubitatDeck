import { createServer, type IncomingMessage, type Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";

export const SAMPLE_DEVICES = [
  {
    id: "1",
    name: "Generic Zigbee Dimmer",
    label: "Kitchen Light",
    // Hubitat really does mix objects into this array.
    capabilities: ["Switch", "SwitchLevel", { attributes: [{ name: "level" }] }],
    commands: [
      { command: "on" },
      { command: "off" },
      { command: "setLevel" },
      { command: "startLevelChange" },
      { command: "refresh" },
      { command: "configure" },
    ],
    attributes: [
      { name: "switch", currentValue: "off" },
      { name: "level", currentValue: 40 },
    ],
  },
  {
    id: "2",
    name: "Generic Z-Wave Lock",
    label: "Front Door",
    capabilities: ["Lock"],
    commands: [{ command: "lock" }, { command: "unlock" }],
    attributes: [{ name: "lock", currentValue: "locked" }],
  },
  {
    id: "3",
    name: "Generic Temperature Sensor",
    label: "Office Temp",
    capabilities: ["TemperatureMeasurement", "Battery"],
    commands: [],
    attributes: [
      { name: "temperature", currentValue: 71.5 },
      { name: "battery", currentValue: 88 },
    ],
  },
  {
    id: "4",
    name: "Generic Thermostat",
    label: "Hall Thermostat",
    capabilities: ["Thermostat"],
    commands: [{ command: "setThermostatMode" }, { command: "setHeatingSetpoint" }],
    attributes: [
      {
        name: "thermostatMode",
        currentValue: "heat",
        dataType: "ENUM",
        values: ["heat", "cool", "auto", "off"],
      },
      { name: "heatingSetpoint", currentValue: 68 },
    ],
  },
  {
    id: "5",
    name: "Generic Zigbee RGBW Light",
    label: "Lamp",
    capabilities: ["Switch", "SwitchLevel", "ColorControl", "ColorTemperature"],
    commands: [
      { command: "on" },
      { command: "off" },
      { command: "setLevel" },
      { command: "setColor" },
      { command: "setColorTemperature" },
    ],
    attributes: [
      { name: "switch", currentValue: "on" },
      { name: "level", currentValue: 100 },
      { name: "hue", currentValue: 0 },
      { name: "saturation", currentValue: 100 },
      { name: "colorMode", currentValue: "RGB" },
    ],
  },
  {
    id: "6",
    name: "Generic Zigbee Button",
    label: "Doorbell Button",
    capabilities: ["PushableButton"],
    commands: [{ command: "push" }],
    attributes: [{ name: "numberOfButtons", currentValue: 1 }],
  },
];

/** Command Details arguments, in the hub's own notation: `*` marks a required one. */
const ARG_TYPES: Record<string, string[]> = {
  setLevel: ["NUMBER, Level*", "NUMBER, Duration"],
  setThermostatMode: ["ENUM, Mode*"],
  setHeatingSetpoint: ["NUMBER, Temperature*"],
  push: ["NUMBER, Button number*"],
};

type RawDevice = { id: unknown; capabilities?: unknown[]; commands?: { command: string }[] };

function argTypes(device: RawDevice | undefined, command: string): string[] | undefined {
  // Momentary's push takes nothing; only PushableButton's takes a number.
  if (command === "push" && device?.capabilities?.includes("Momentary")) return undefined;
  return ARG_TYPES[command];
}

export type FakeHub = {
  apiUrl: string;
  host: string;
  token: string;
  /** Every request path the hub received, in order. Query string included. */
  requests: string[];
  /** Number of eventsocket clients currently connected. */
  readonly connectionCount: number;
  emit(event: object): void;
  setDevices(devices: unknown[]): void;
  setModes(modes: unknown[]): void;
  /** Changes the token every subsequent request must present, e.g. to simulate rotation/revocation. */
  setToken(token: string): void;
  /** Makes every subsequent request fail with this status (socket connections are unaffected). Pass undefined to go back to normal. */
  setErrorStatus(status: number | undefined): void;
  close(): Promise<void>;
};

export async function startFakeHub(
  /** `port` pins the listener so a hub can be stopped and brought back up on the
   *  same address, which is what a hub reboot looks like to the plugin. Omit it
   *  (the default) to take any free ephemeral port. */
  opts: { token?: string; errorStatus?: number; port?: number; noHsm?: boolean } = {},
): Promise<FakeHub> {
  let token = opts.token ?? "test-token";
  let errorStatus = opts.errorStatus;
  let devices: unknown[] = structuredClone(SAMPLE_DEVICES);
  let modes: unknown[] = [
    { id: 1, name: "Day", active: true },
    { id: 2, name: "Night", active: false },
  ];
  const findDevice = (id: string) => (devices as RawDevice[]).find((d) => String(d.id) === id);
  const requests: string[] = [];
  const sockets = new Set<WebSocket>();

  const server: Server = createServer((req: IncomingMessage, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    requests.push(req.url ?? "");

    if (url.searchParams.get("access_token") !== token) {
      res.writeHead(401).end("Unauthorized");
      return;
    }

    if (errorStatus !== undefined) {
      res.writeHead(errorStatus).end("Server error");
      return;
    }

    const path = url.pathname.replace("/apps/api/1", "");
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));

    if (path === "/devices/all") return json(devices);
    if (path === "/modes") return json(modes);
    // A hub without HSM installed answers /hsm with an error.
    if (path === "/hsm") return opts.noHsm ? res.writeHead(404).end() : json({ hsm: "disarmed" });

    // Registered ahead of the command catch-all: "/devices/1/commands" is
    // shaped exactly like "send the command named `commands`", and the
    // metadata reading is the one Hubitat gives it too.
    const commandsMatch = /^\/devices\/([^/]+)\/commands$/.exec(path);
    if (commandsMatch) {
      const device = findDevice(commandsMatch[1]);
      return json(
        (device?.commands ?? []).map(({ command }) => {
          const type = argTypes(device, command);
          return type ? { command, type } : { command };
        }),
      );
    }

    // Stricter than a real hub on purpose, so a forgotten argument fails a test.
    const sendMatch = /^\/devices\/([^/]+)\/([^/]+)(\/.+)?$/.exec(path);
    if (sendMatch && !sendMatch[3] && argTypes(findDevice(sendMatch[1]), sendMatch[2])?.[0].endsWith("*")) {
      return res.writeHead(400).end("Missing required argument");
    }

    const deviceMatch = /^\/devices\/([^/]+)$/.exec(path);
    if (deviceMatch) {
      const device = findDevice(deviceMatch[1]);
      if (!device) return res.writeHead(404).end("Not found");
      return json(device);
    }

    // Commands and mode/hsm setters all return 200 with a small body.
    return json({ ok: true });
  });

  const wss = new WebSocketServer({ server, path: "/eventsocket" });
  wss.on("connection", (ws) => {
    sockets.add(ws);
    ws.on("close", () => sockets.delete(ws));
  });

  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const host = `127.0.0.1:${port}`;

  return {
    apiUrl: `http://${host}/apps/api/1`,
    host,
    token,
    requests,
    get connectionCount() {
      return sockets.size;
    },
    emit: (event) => {
      for (const ws of sockets) ws.send(JSON.stringify(event));
    },
    setDevices: (d) => {
      devices = d;
    },
    setModes: (m) => {
      modes = m;
    },
    setToken: (t) => {
      token = t;
    },
    setErrorStatus: (status) => {
      errorStatus = status;
    },
    close: async () => {
      for (const ws of sockets) ws.terminate();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
