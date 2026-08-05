# Domain glossary

The words this codebase uses for Hubitat and Stream Deck concepts. Add a term
here when a module is named after an idea that isn't obvious from the code.

## Hubitat

**Device** — anything the hub exposes over the Maker API, identified by a
`DeviceId`. Carries `capabilities` (what it can do), `commands` (what it
accepts), and `attributes` (its current readings). Hubitat mixes objects into
the capability and command arrays; `parseDevice` normalises that away.

**Capability** — Hubitat's word for a device trait: `Switch`, `SwitchLevel`,
`Lock`, `ColorControl`. A key offers every command the hub reports for a
device; capabilities decide only which of those are promoted to the **Common**
group (see ADR-0002).

**Command Details** — the argument names, types, and enum values for a
device's commands. Separate from the command *names*, and fetched separately
and lazily, only for the device open in a property inspector. Often absent;
everything must still work when it is.

**Toggle** — a synthetic command, not one Hubitat has. It means on↔off for a
**Switch** and lock↔unlock for a **Lock**, and is resolved to a real command
before it reaches the hub.

**Hub Target** — a *hub-wide* state a key can point at, as opposed to a
single device: a **mode** or an **HSM state**. A target is something the hub
*holds* — it has a current value a key can render and validate against. They
are grouped because their values all look alike (short strings and integers),
so a value left over from one target would silently act on another (see
ADR-0003). Scenes are not targets — see **Scene**.

**Scene** — Hubitat has no scene API. A scene activator is just a switch whose
*driver name* mentions "Scene", turned on to fire. That heuristic lives in
`isSceneDevice` and is the only definition we have. A scene is *fired, not
held* — it has no current value — so it is its own action (Activate Scene),
not a Hub Target (see ADR-0005).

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
