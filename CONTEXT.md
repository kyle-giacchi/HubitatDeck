# Domain glossary

The words this codebase uses for Hubitat and Stream Deck concepts. Add a term
here when a module is named after an idea that isn't obvious from the code.

## Hubitat

**Device** — anything the hub exposes over the Maker API, identified by a
`DeviceId`. Carries `capabilities` (what it can do), `commands` (what it
accepts), and `attributes` (its current readings). Hubitat mixes objects into
the capability and command arrays; `parseDevice` normalises that away.

**Capability** — Hubitat's word for a device trait: `Switch`, `SwitchLevel`,
`Lock`, `ColorControl`. Which commands a key can offer is derived from these,
not from the raw command list (see `commandsFor`).

**Hub Target** — the three kinds of *hub-wide* thing a key can point at, as
opposed to a single device: a **mode**, an **HSM state**, or a **scene**. They
are grouped because they share one problem — their values all look alike
(short strings and integers), so a value left over from one target would
silently act on another. `src/hubitat/target.ts` owns all four rules per
target (list, validate, staleness, activate) in one table so a target cannot
be half-added.

**Scene** — Hubitat has no scene API. A scene activator is just a switch whose
*driver name* mentions "Scene", turned on to fire. That heuristic lives in
`isSceneDevice` and is the only definition we have.

**Connecting window** — the gap between `hub.configure()` and the first
device list landing, when `hub.status` is `"connecting"` and the device store
is empty. Anything that validates against the store must treat "unknown" as
"don't know yet", not as "no".

## Stream Deck

**Key** — one visible instance of an action on the hardware, identified by
`action.id`. Two keys can run the same action with different settings, so
per-key state belongs in a map keyed by `action.id`, never on the action.

**Key Binding** — the rule that a key holds exactly one live subscription:
bound when it appears, replaced when its settings change, released when it
disappears. `RenderedAction` (`src/actions/rendered-action.ts`) enforces it;
subclasses only implement `bind`, which draws and returns the unsubscribe.

**Global settings** — the API URL and access token. These live in Stream Deck
*global* settings, never per-action, because there is one hub.
