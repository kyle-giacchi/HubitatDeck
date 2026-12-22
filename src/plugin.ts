import streamDeck from "@elgato/streamdeck";

import { ActivateScene } from "./actions/activate-scene";
import { DeviceControl } from "./actions/device-control";
import { HubControl } from "./actions/hub-control";
import type { HubStatusPayload } from "./actions/panel";
import { SimpleSwitch } from "./actions/simple-switch";
import { hub } from "./hubitat/hub";
import type { GlobalSettings } from "./hubitat/types";
import { applyLook } from "./render/look";

streamDeck.logger.setLevel("info");

// Node exits the process on an unhandled rejection, and this plugin is full of
// deliberate fire-and-forget work (`void this.#sendOptions(…)`, `void
// action.setImage(…)`, the poll and retry timers). One rejected push to a panel
// that just closed would otherwise take every key on the deck dead until the
// user restarts Stream Deck. A stale key beats no plugin.
process.on("unhandledRejection", (reason) => {
  streamDeck.logger.error("Unhandled promise rejection", reason);
});
process.on("uncaughtException", (error) => {
  streamDeck.logger.error("Uncaught exception", error);
});

streamDeck.actions.registerAction(new DeviceControl());
streamDeck.actions.registerAction(new HubControl());
streamDeck.actions.registerAction(new ActivateScene());
streamDeck.actions.registerAction(new SimpleSwitch());

// The property inspector asks for devices the moment global settings land, but
// configure() is still connecting then and has nothing to give. Nudge it to ask
// again whenever the connection resolves, or a first-time user sees an empty
// dropdown until they close and reopen the panel. No-op when no panel is open.
hub.onStatus(
  () => void streamDeck.ui.sendToPropertyInspector({ event: "hubStatus" } satisfies HubStatusPayload),
);

// Global settings changing means a new hub, a new token, or both: reconfigure.
async function configure(settings: GlobalSettings): Promise<void> {
  applyLook(settings);
  await hub.configure(settings);
}

streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>(async (ev) => {
  streamDeck.logger.info("Global settings changed, reconfiguring hub connection");
  await configure(ev.settings);
});

// A sleeping PC can strand the event socket half-open (see hub.reconnect).
streamDeck.system.onSystemDidWakeUp(() => {
  streamDeck.logger.info("System woke from sleep, reconnecting to the hub");
  void hub.reconnect();
});

await streamDeck.connect();
// scripts/reload.mjs waits for a log line to know the new bundle is up.
streamDeck.logger.info("Plugin connected, configuring hub connection");
// Reading settings does not fire onDidReceiveGlobalSettings, so apply them here.
await configure(await streamDeck.settings.getGlobalSettings<GlobalSettings>());
