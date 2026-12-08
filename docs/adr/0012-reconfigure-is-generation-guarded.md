# Reconfigure is generation-guarded

Stream Deck sends `didReceiveGlobalSettings` whenever the global settings
change, and these events can arrive close together. `plugin.ts` calls
`hub.configure()` on each, so configures overlap, each with fetches in flight.
Cancelling the old requests would need an abort path through every client
call. Instead, `hub` keeps a `#generation` counter: `configure()` and
`dispose()` bump it, and every async continuation captures the generation it
started under and re-checks it before committing state.

## Consequences

Any new `await` in `hub.ts` that is followed by a state write needs the same
check (`if (generation !== this.#generation) return`). Without it, a slow
response from an old URL or token can overwrite the newer hub. It fails
silently, and only under real timing, so the tests won't catch a missing guard
unless they race two configures on purpose.
