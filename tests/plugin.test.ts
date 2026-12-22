import streamDeck from "@elgato/streamdeck";
import { expect, it, vi } from "vitest";
import { hub } from "../src/hubitat/hub";

it("connects to the hub with the saved settings at startup", async () => {
  const settings = { apiUrl: "http://hub.local/apps/api/1", accessToken: "t" };
  vi.spyOn(streamDeck.actions, "registerAction").mockImplementation(() => {});
  vi.spyOn(streamDeck, "connect").mockResolvedValue();
  vi.spyOn(streamDeck.settings, "getGlobalSettings").mockResolvedValue(settings);
  const configure = vi.spyOn(hub, "configure").mockResolvedValue();

  await import("../src/plugin");

  // Reading settings fires no event, so startup has to apply them itself.
  expect(configure).toHaveBeenCalledWith(settings);
});
