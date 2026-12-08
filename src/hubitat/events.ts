import streamDeck from "@elgato/streamdeck";

import type { HubEvent } from "./types";

const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 30_000;

/** Node's WebSocket has no ping/pong, so a hub that loses power without closing
 *  the socket looks connected forever. Reopen after this long without a message.
 *  A quiet house trips it harmlessly: the reopen is silent (see #reopen). */
export const SILENCE_MS = 10 * 60_000;

/** The original retried flat every 2s forever. This doubles and caps. */
export function backoffDelay(attempt: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
}

export function parseHubEvent(raw: string): HubEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const r = parsed as Record<string, unknown>;
  if (typeof r.name !== "string") return null;

  return {
    source: typeof r.source === "string" ? r.source : "",
    name: r.name,
    value: String(r.value ?? ""),
    // The socket sends numbers; REST sends strings. Normalise here, once.
    deviceId: r.deviceId === undefined || r.deviceId === null ? undefined : String(r.deviceId),
    // The only place the hub ever states a unit. Kept raw ("°F", "%", "lux") —
    // interpreting it is style.ts's job, not the transport's.
    unit: typeof r.unit === "string" && r.unit !== "" ? r.unit : undefined,
  };
}

export type EventSocketOptions = {
  host: string;
  onEvent: (event: HubEvent) => void;
  onStatus: (status: "connecting" | "online" | "offline") => void;
};

export class EventSocket {
  readonly #opts: EventSocketOptions;
  #ws: WebSocket | undefined;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #silenceTimer: ReturnType<typeof setTimeout> | undefined;
  #attempt = 0;
  #stopped = true;

  constructor(opts: EventSocketOptions) {
    this.#opts = opts;
  }

  start(): void {
    if (!this.#stopped) return; // already started; avoid orphaning the live socket
    this.#stopped = false;
    this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    clearTimeout(this.#silenceTimer);
    this.#silenceTimer = undefined;
    if (this.#ws) {
      // Drop handlers first so the close does not trigger a reconnect.
      this.#ws.onclose = null;
      this.#ws.onerror = null;
      this.#ws.onmessage = null; // a closing socket can still deliver a buffered frame
      this.#ws.close();
      this.#ws = undefined;
    }
  }

  #armSilence(): void {
    clearTimeout(this.#silenceTimer);
    this.#silenceTimer = setTimeout(() => this.#reopen(), SILENCE_MS);
  }

  /** Silent reconnect: the status stays "online" throughout, so keys don't
   *  flicker. If the new socket fails, the normal close path reports offline. */
  #reopen(): void {
    if (this.#stopped) return;
    streamDeck.logger.info(`[hubitat] eventsocket silent for ${SILENCE_MS}ms, reopening`);
    if (this.#ws) {
      this.#ws.onclose = null;
      this.#ws.onerror = null;
      this.#ws.onmessage = null; // a closing socket can still deliver a buffered frame
      this.#ws.close();
      this.#ws = undefined;
    }
    this.#connect(true);
  }

  #connect(quiet = false): void {
    if (this.#stopped) return;
    // Only the first attempt is "connecting". A retry means we already reported
    // offline, and re-reporting connecting each time reads as healthy to the
    // renderer — the whole deck would strobe offline→ok→offline every 2-30s for
    // the length of the outage.
    if (this.#attempt === 0 && !quiet) this.#opts.onStatus("connecting");

    let ws: WebSocket;
    try {
      ws = new WebSocket(`ws://${this.#opts.host}/eventsocket`);
    } catch (error) {
      // A host the URL parser rejects throws here, synchronously — and this
      // runs from a timer, where an escaping throw is an uncaught exception
      // that takes the whole plugin host down. Treat it as a disconnect.
      this.#ws = undefined;
      this.#scheduleRetry(error);
      return;
    }
    this.#ws = ws;

    ws.onopen = () => {
      this.#attempt = 0;
      this.#armSilence();
      this.#opts.onStatus("online");
    };

    ws.onmessage = (message) => {
      this.#armSilence();
      const event = parseHubEvent(String(message.data));
      if (event) this.#opts.onEvent(event);
    };

    const onClose = () => {
      if (this.#stopped || this.#ws !== ws) return;
      this.#ws = undefined;
      clearTimeout(this.#silenceTimer);
      this.#scheduleRetry();
    };

    ws.onclose = onClose;
    ws.onerror = () => ws.close();
  }

  #scheduleRetry(error?: unknown): void {
    this.#opts.onStatus("offline");
    const delay = backoffDelay(this.#attempt++);
    const message = `[hubitat] eventsocket disconnected from ${this.#opts.host}, retrying (attempt ${this.#attempt}) in ${delay}ms`;
    if (error === undefined) streamDeck.logger.warn(message);
    else streamDeck.logger.warn(message, error);
    this.#retryTimer = setTimeout(() => this.#connect(), delay);
  }
}
