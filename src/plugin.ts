import streamDeck from "@elgato/streamdeck";

// @elgato/streamdeck@2.x models LogLevel as a string-literal type, not a
// runtime enum, so there is no `LogLevel.INFO` to import; "info" is
// equivalent.
streamDeck.logger.setLevel("info");

streamDeck.connect();
