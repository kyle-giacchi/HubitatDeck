import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseHubEvent } from "../../src/hubitat/events";

// Frames recorded from a real hub by scripts/capture-events.mjs. The fake hub
// and the other tests encode what we *think* Hubitat sends; these are what it did.
const DIR = join(__dirname, "../fixtures/eventsocket");
const frames = (() => {
  try {
    return readdirSync(DIR)
      .filter((f) => f.endsWith(".jsonl"))
      .flatMap((f) =>
        readFileSync(join(DIR, f), "utf8")
          .split("\n")
          .filter((line) => line.trim() !== "")
          .map((line) => ({ file: f, line })),
      );
  } catch {
    return [];
  }
})();

describe.skipIf(frames.length === 0)("captured event-socket frames", () => {
  it.each(frames)("$file parses: $line", ({ line }) => {
    expect(parseHubEvent(line)).not.toBeNull();
  });

  // hub.ts routes mode/HSM changes on source === "LOCATION"; a real frame that
  // says otherwise means Hub Control keys never hear about the change.
  it("mode and hsmStatus frames are LOCATION events", () => {
    const location = frames
      .map(({ line }) => parseHubEvent(line))
      .filter((e) => e?.name === "mode" || e?.name === "hsmStatus");
    for (const event of location) expect(event?.source).toBe("LOCATION");
  });
});
