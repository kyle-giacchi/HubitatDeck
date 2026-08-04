import streamDeck from "@elgato/streamdeck";

import { DeviceControl } from "./actions/device-control";
import { DeviceStatus } from "./actions/device-status";
import { HubControl } from "./actions/hub-control";
import { hub } from "./hubitat/hub";
import type { GlobalSettings } from "./hubitat/types";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new DeviceControl());
streamDeck.actions.registerAction(new DeviceStatus());
streamDeck.actions.registerAction(new HubControl());

// The property inspector asks for devices the moment global settings land, but
// configure() is still connecting then and has nothing to give. Nudge it to ask
// again whenever the connection resolves, or a first-time user sees an empty
// dropdown until they close and reopen the panel. No-op when no panel is open.
hub.onStatus(() => void streamDeck.ui.sendToPropertyInspector({ event: "hubStatus" }));

// Global settings changing means a new hub, a new token, or both: reconfigure.
streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>(async (ev) => {
  streamDeck.logger.info("Global settings changed, reconfiguring hub connection");
  await hub.configure(ev.settings);
});

await streamDeck.connect();
await streamDeck.settings.getGlobalSettings<GlobalSettings>();
