import { afterEach, describe, expect, it } from "vitest";
import { SAMPLE_DEVICES, startFakeHub, type FakeHub } from "../fixtures/fake-hub";
import {
  HubitatAuthError,
  HubitatClient,
  HubitatUnreachableError,
  hostFromApiUrl,
  isCloudUrl,
  isValidApiUrl,
  normalizeApiUrl,
  parseArgSpec,
  parseCommands,
  parseDevice,
  parseEnums,
} from "../../src/hubitat/client";

let hub: FakeHub;
afterEach(async () => await hub?.close());

describe("parseDevice", () => {
  it("flattens attributes and normalises ids to strings", () => {
    const d = parseDevice({
      id: 7,
      name: "Driver",
      label: "Lamp",
      capabilities: ["Switch"],
      commands: [{ command: "on" }],
      attributes: [{ name: "switch", currentValue: "on" }],
    });
    expect(d.id).toBe("7");
    expect(d.attributes.switch).toBe("on");
    expect(d.commands).toEqual(["on"]);
  });

  it("drops non-string entries from capabilities", () => {
    const d = parseDevice({
      id: "1",
      name: "D",
      label: "L",
      capabilities: ["Switch", { attributes: [] }, "SwitchLevel"],
      commands: [],
      attributes: [],
    });
    expect(d.capabilities).toEqual(["Switch", "SwitchLevel"]);
  });

  it("falls back to name when label is absent", () => {
    const d = parseDevice({ id: "1", name: "Driver", capabilities: [], commands: [], attributes: [] });
    expect(d.label).toBe("Driver");
  });

  // A leading space sorts ahead of every letter, so an untrimmed label jumps
  // to the top of every otherwise-alphabetical dropdown.
  it("trims surrounding whitespace from label and name", () => {
    const d = parseDevice({ id: "1", name: " Driver ", label: " Dining 1 ", capabilities: [], commands: [], attributes: [] });
    expect(d.label).toBe("Dining 1");
    expect(d.name).toBe("Driver");
  });

  // Rooms group the device dropdown, but they are optional in Hubitat and
  // absent entirely on older firmware — an empty room must stay empty rather
  // than becoming the string "null", which would read as a room name.
  it("reads the room, and tolerates it being unset or missing", () => {
    const base = { id: "1", name: "Driver", capabilities: [], commands: [], attributes: [] };
    expect(parseDevice({ ...base, room: " Kitchen " }).room).toBe("Kitchen");
    expect(parseDevice({ ...base, room: null }).room).toBe("");
    expect(parseDevice(base).room).toBe("");
  });

  // /devices/all — the endpoint the whole device list is built from — returns
  // attributes as a map, not the array /devices/{id} returns. Reading only the
  // array form left every device with no attributes at all, so the Attribute
  // dropdown stayed empty except for devices whose events happened to arrive.
  it("reads the /devices/all attribute map, keeping numbers numeric", () => {
    const d = parseDevice({
      id: "1",
      name: "Sengled Element Color Plus",
      label: "Lamp",
      capabilities: ["Switch"],
      commands: [{ command: "on" }],
      attributes: {
        RGB: null,
        dataType: "STRING",
        values: null,
        colorMode: "RGB",
        level: "0",
        colorTemperature: "2500",
        switch: "off",
      },
    });
    expect(Object.keys(d.attributes).sort()).toEqual([
      "RGB",
      "colorMode",
      "colorTemperature",
      "level",
      "switch",
    ]);
    expect(d.attributes.level).toBe(0);
    expect(d.attributes.colorTemperature).toBe(2500);
    expect(d.attributes.switch).toBe("off");
    expect(d.attributes.RGB).toBeNull();
  });

  it("falls back to name when label is only whitespace", () => {
    const d = parseDevice({ id: "1", name: "Driver", label: "   ", capabilities: [], commands: [], attributes: [] });
    expect(d.label).toBe("Driver");
  });
});

describe("url helpers", () => {
  it("detects cloud endpoints", () => {
    expect(isCloudUrl("https://cloud.hubitat.com/api/abc/apps/12")).toBe(true);
    expect(isCloudUrl("http://192.168.1.2/apps/api/229")).toBe(false);
  });

  it("rejects a paste that is not a URL at all", () => {
    expect(isValidApiUrl("http://192.168.1.2/apps/api/229")).toBe(true);
    expect(isValidApiUrl("  192.168.1.2/apps/api/229/  ")).toBe(true);
    // What a user actually pastes into the wrong box: the token, a hub name
    // with a space, nothing.
    expect(isValidApiUrl("a1b2c3d4-0000-0000-0000-abcdef")).toBe(true); // parses as a host; the hub call is what rejects it
    expect(isValidApiUrl("my hub")).toBe(false);
    expect(isValidApiUrl("")).toBe(false);
    expect(isValidApiUrl("http://")).toBe(false);
  });

  it("extracts host with port", () => {
    expect(hostFromApiUrl("http://192.168.1.2:8080/apps/api/229")).toBe("192.168.1.2:8080");
    expect(hostFromApiUrl("http://192.168.1.2/apps/api/229")).toBe("192.168.1.2");
  });

  it("reduces a pasted Maker API sample URL to its base", () => {
    const base = "http://192.168.1.2/apps/api/229";
    // What the Maker API page actually shows the user, verbatim.
    expect(normalizeApiUrl(`${base}/devices?access_token=abc-123`)).toBe(base);
    expect(normalizeApiUrl(`${base}/devices/[Device ID]/[Command]?access_token=x`)).toBe(base);
    expect(normalizeApiUrl(`${base}/modes?access_token=x`)).toBe(base);
    expect(normalizeApiUrl(`${base}/hsm?access_token=x`)).toBe(base);
    // Copies that lost the scheme, gained whitespace, or kept a trailing slash.
    expect(normalizeApiUrl("  192.168.1.2/apps/api/229/  ")).toBe(base);
    expect(normalizeApiUrl(base)).toBe(base);
    // Cloud URLs survive the same treatment, and detection still works on the raw paste.
    expect(normalizeApiUrl("https://cloud.hubitat.com/api/abc/apps/12/devices?access_token=x")).toBe(
      "https://cloud.hubitat.com/api/abc/apps/12",
    );
    expect(isCloudUrl("cloud.hubitat.com/api/abc/apps/12/devices?access_token=x")).toBe(true);
  });
});

describe("HubitatClient", () => {
  it("lists devices", async () => {
    hub = await startFakeHub();
    const client = new HubitatClient(hub.apiUrl, hub.token);
    const devices = await client.listDevices();

    expect(devices).toHaveLength(SAMPLE_DEVICES.length);
    expect(devices[0].label).toBe("Kitchen Light");
    expect(devices[0].capabilities).toEqual(["Switch", "SwitchLevel"]);
    expect(devices[0].attributes.level).toBe(40);
  });

  it("builds command urls with and without a value", async () => {
    hub = await startFakeHub();
    const client = new HubitatClient(hub.apiUrl, hub.token);

    await client.sendCommand("1", "on");
    await client.sendCommand("1", "setLevel", 60);

    expect(hub.requests.at(-2)).toContain("/apps/api/1/devices/1/on?");
    expect(hub.requests.at(-1)).toContain("/apps/api/1/devices/1/setLevel/60?");
  });

  it("throws HubitatAuthError on a rejected token", async () => {
    hub = await startFakeHub({ token: "right" });
    const client = new HubitatClient(hub.apiUrl, "wrong");
    await expect(client.listDevices()).rejects.toBeInstanceOf(HubitatAuthError);
  });

  it("throws HubitatUnreachableError when the hub is down", async () => {
    hub = await startFakeHub();
    const apiUrl = hub.apiUrl;
    await hub.close();
    const client = new HubitatClient(apiUrl, "token");
    await expect(client.listDevices()).rejects.toBeInstanceOf(HubitatUnreachableError);
  });

  it("throws HubitatUnreachableError on a non-ok http status, without leaking the token", async () => {
    hub = await startFakeHub({ errorStatus: 500 });
    const client = new HubitatClient(hub.apiUrl, hub.token);

    await expect(client.listDevices()).rejects.toBeInstanceOf(HubitatUnreachableError);
    await expect(client.listDevices()).rejects.toMatchObject({
      message: expect.not.stringContaining(hub.token),
    });
  });

  it("reads modes and hsm", async () => {
    hub = await startFakeHub();
    const client = new HubitatClient(hub.apiUrl, hub.token);

    expect(await client.listModes()).toEqual([
      { id: "1", name: "Day", active: true },
      { id: "2", name: "Night", active: false },
    ]);
    expect(await client.getHsm()).toBe("disarmed");

    await client.setMode("2");
    expect(hub.requests.at(-1)).toContain("/apps/api/1/modes/2?");
    await client.setHsm("armAway");
    expect(hub.requests.at(-1)).toContain("/apps/api/1/hsm/armAway?");
  });
});

describe("parseArgSpec", () => {
  it("parses a required numeric argument spec", () => {
    expect(parseArgSpec("NUMBER, Level*")).toEqual({
      name: "Level",
      type: "NUMBER",
      required: true,
    });
  });

  it("parses an optional argument spec", () => {
    expect(parseArgSpec("NUMBER, Duration")).toEqual({
      name: "Duration",
      type: "NUMBER",
      required: false,
    });
  });

  it("parses an enum argument spec", () => {
    expect(parseArgSpec("ENUM, Mode*")).toEqual({ name: "Mode", type: "ENUM", required: true });
  });

  it("tolerates an argument spec with no name", () => {
    expect(parseArgSpec("STRING")).toEqual({ name: "", type: "STRING", required: false });
  });

  it("rejects a non-string argument spec", () => {
    expect(parseArgSpec(undefined)).toBeUndefined();
    expect(parseArgSpec({ type: "NUMBER" })).toBeUndefined();
    expect(parseArgSpec("")).toBeUndefined();
  });
});

describe("parseCommands", () => {
  it("parses a command list, defaulting a typeless command to no arguments", () => {
    expect(
      parseCommands([
        { command: "on" },
        { command: "setLevel", type: ["NUMBER, Level*", "NUMBER, Duration"] },
      ]),
    ).toEqual([
      { command: "on", args: [] },
      {
        command: "setLevel",
        args: [
          { name: "Level", type: "NUMBER", required: true },
          { name: "Duration", type: "NUMBER", required: false },
        ],
      },
    ]);
  });

  it("skips command entries with no usable command name", () => {
    expect(parseCommands([{ command: 5 }, "on", { command: "off" }])).toEqual([
      { command: "off", args: [] },
    ]);
  });

  it("returns an empty command list for a non-array payload", () => {
    expect(parseCommands(undefined)).toEqual([]);
    expect(parseCommands({ commands: [] })).toEqual([]);
  });
});

describe("parseEnums", () => {
  it("extracts enum values from the array attribute shape", () => {
    expect(
      parseEnums({
        attributes: [
          { name: "thermostatMode", currentValue: "heat", values: ["heat", "cool", "off"] },
          { name: "temperature", currentValue: 71.5 },
        ],
      }),
    ).toEqual({ thermostatMode: ["heat", "cool", "off"] });
  });

  it("ignores enum entries that are empty or not strings", () => {
    expect(
      parseEnums({
        attributes: [
          { name: "a", values: [] },
          { name: "b", values: [1, 2] },
          { name: "c", values: ["ok", 3] },
        ],
      }),
    ).toEqual({ c: ["ok"] });
  });

  it("returns no enums for the map attribute shape", () => {
    // /devices/all flattens dataType/values into the attribute map, where they
    // belong to no particular attribute. Only the array shape is usable.
    expect(
      parseEnums({ attributes: { switch: "off", dataType: "ENUM", values: ["on", "off"] } }),
    ).toEqual({});
  });
});

describe("HubitatClient.deviceDetails", () => {
  it("fetches command arg specs and enum values for one device", async () => {
    hub = await startFakeHub();
    const client = new HubitatClient(hub.apiUrl, hub.token);

    const dimmer = await client.deviceDetails("1");
    expect(dimmer.commands).toContainEqual({
      command: "setLevel",
      args: [
        { name: "Level", type: "NUMBER", required: true },
        { name: "Duration", type: "NUMBER", required: false },
      ],
    });
    expect(dimmer.commands).toContainEqual({ command: "on", args: [] });
    expect(dimmer.enums).toEqual({});

    const thermostat = await client.deviceDetails("4");
    expect(thermostat.enums).toEqual({ thermostatMode: ["heat", "cool", "auto", "off"] });
  });

  it("rejects with HubitatAuthError when the token is bad", async () => {
    hub = await startFakeHub();
    const client = new HubitatClient(hub.apiUrl, "wrong-token");
    await expect(client.deviceDetails("1")).rejects.toBeInstanceOf(HubitatAuthError);
  });
});
