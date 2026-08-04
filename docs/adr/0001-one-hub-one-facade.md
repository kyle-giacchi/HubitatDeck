# One hub, one facade

A Hubitat deployment is one hub per home, so this plugin models exactly one:
`src/hubitat/hub.ts` exports a singleton `hub` that owns the client, the event
socket, the device store, and connection status, and actions never reach past
it to `client.ts`. Two things follow from that premise rather than being
separate decisions — credentials live in Stream Deck *global* settings (a
second hub would have nowhere to put its token), and the transport is chosen
from the URL, with a local URL getting a live event socket and a cloud URL
falling back to a 30s poll.

## Consequences

Multi-hub is an explicit no, not a not-yet — there is no seam left open for it.
Reversing this means a hub selector on every property inspector, per-hub
credential storage, and a hub id in every action's settings: a cost paid by
every user to serve the rare multi-hub household.

Because one object is shared by every key, reconfiguration is racy by nature.
`hub.configure()` carries a generation counter and any async continuation must
re-check its generation before committing state, or a stale hub overwrites a
newer one.
