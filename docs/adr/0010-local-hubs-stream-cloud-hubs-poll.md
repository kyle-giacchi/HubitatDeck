# Local hubs stream, cloud hubs poll

A local Maker API URL gets the hub's event socket (`ws://<hub>/eventsocket`), so
a key changes as soon as its device does. A cloud URL has no socket, so `hub`
re-reads the device list every `CLOUD_POLL_MS` (30s). Both paths ship and both
must keep working; a change tested on one is half-tested.

## Consequences

- **Optimistic updates.** After a command succeeds, the `OPTIMISTIC` table in
  `hub.ts` writes the attributes it should have changed into the store, so a
  cloud key doesn't wait for the next poll. A command missing from the table
  lags by up to 30s on cloud. On local, the socket's echo makes the table
  mostly redundant.
  `lock` and `unlock` are left out on purpose: the hub accepting one doesn't
  mean the bolt moved, and a jammed lock may never send a correction. A lock
  key waits for the hub's report, up to 30s on cloud.
- **Every refresh re-reads hub-wide state.** `#refresh()` also reads the mode
  list and HSM status (ADR-0011). It runs on connect, on every reconnect and on
  every cloud poll, so a cloud poll is three requests.
- **Local hubs poll the mode list only.** Editing modes sends no event, so
  `/modes` is re-read every `MODES_TTL_MS` (60s). A press never waits on it.
- **A failed re-read retries.** While the socket is up, a failed refresh
  retries with the same backoff as the first connect.
- **Units only come from the socket.** The REST device list has no units.
  `DeviceStore.replaceAll` carries the socket's units across a re-read, and a
  cloud hub never has any.
- **A half-open socket is detected by silence.** Node's `WebSocket` has no
  ping/pong. A hub that loses power, or a PC that sleeps, leaves the socket
  looking open. Two things recover it: `systemDidWakeUp` calls
  `hub.reconnect()`, and `EventSocket` reopens after `SILENCE_MS` (10 minutes)
  with no message. A quiet house trips the silence timer when nothing is wrong.
  That is accepted: the reopen keeps the status `online`, and the re-read it
  triggers is one refresh (three requests).
