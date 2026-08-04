import { createServer, type IncomingMessage, type Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";

export const SAMPLE_DEVICES = [
  {
    id: "1",
    name: "Generic Zigbee Dimmer",
    label: "Kitchen Light",
    // Hubitat really does mix objects into this array.
    capabilities: ["Switch", "SwitchLevel", { attributes: [{ name: "level" }] }],
    commands: [{ command: "on" }, { command: "off" }, { command: "setLevel" }],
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
];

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
  opts: { token?: string; errorStatus?: number; port?: number } = {},
): Promise<FakeHub> {
  let token = opts.token ?? "test-token";
  let errorStatus = opts.errorStatus;
  let devices: unknown[] = structuredClone(SAMPLE_DEVICES);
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
    if (path === "/modes") {
      return json([
        { id: 1, name: "Day", active: true },
        { id: 2, name: "Night", active: false },
      ]);
    }
    if (path === "/hsm") return json({ hsm: "disarmed" });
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
