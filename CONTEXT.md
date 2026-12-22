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

**Active** — a Hub Target value is active when the hub is currently in that
state. A Hub Control key is lit only while its value is active, or while the
hub's state is not known yet (see ADR-0011).

**Scene** — Hubitat has no scene API. A scene activator is just a switch whose
*driver name* mentions "Scene", turned on to fire. That heuristic lives in
`isSceneDevice` and is the only definition we have. A scene is *fired, not
held* — it has no current value — so it is its own action (Activate Scene),
not a Hub Target (see ADR-0005).

**Connecting window** — the gap between `hub.configure()` and the first
device list landing, when `hub.status` is `"connecting"` and the device store
is empty. Anything that validates against the store must treat "unknown" as
"don't know yet", not as "no".

**Primary Attribute** — the one attribute a device is *about*: `level` for a
dimmer, `position` for a shade, `temperature` for a thermometer. Derived from
capabilities, never stored. It seeds a key's attribute choice and decides which
appearance settings are meaningful at all — an attribute with no numeric bounds
has no **Gauge Ring** to configure.

## Rendering

**Look** — the global settings that change how keys draw: **Default Accent**,
temperature scale and **Threshold Ladder** tuning. `src/render/look.ts` owns
them, and every **Key Binding** redraws when they change.

**Glyph** — the built-in icon on a key. Chosen in two steps: **capability**
picks the *family* (bulb, fan, switch — all three report the `switch`
attribute), and **attribute** picks the *state within* that family (on/off,
open/part-open/closed). Neither half can do the job alone. "No glyph" is a
legitimate answer, not a gap: a device whose whole point is a number gets none.

A **mode** — a thermostat heating rather than cooling — is carried by the
glyph, never by colour. Colour is spent entirely on the resting/attention
distinction below, and a third meaning layered onto it makes all three harder
to read.

**Border** — the rounded *square* stroke inset from the key's edge. Signals
**state**: on, off, open, detected.

**Default Accent** — the colour a device wears when it is simply *on* and
nothing is the matter: a lit bulb, a closed contact, a healthy battery, someone
home. One global setting, so a user recolours their whole deck at once. It
replaces what used to be a hardcoded green.

**Threshold Colour** — the colour a device wears when a reading has crossed
into territory worth noticing: a door open, a leak wet, smoke detected, a
battery under its low mark. Never the **Default Accent**, because the whole
point is to stand out from the resting deck. Never red either — red means only
that a key *cannot tell you anything* (hub unreachable, token refused, device
gone), and a battery key that goes red on a flat cell and red on an outage has
told you nothing at all.

**Threshold Ladder** — a numeric attribute's crossings, as ordered stages with
a direction (`below` for a battery, `above` for a ceiling). Each stage carries
a colour and may carry a **Glyph**, so the icon and the colour change at the
same reading rather than drifting apart in two tables. The most severe stage is
amber by default. An attribute that is bad at *both* ends needs two ladders —
though `temperature` needs none, being a continuous **Text Tint** instead.

**Text Tint** — colour applied to the printed reading rather than to the
**Border**. For an attribute whose number *is* the key: a temperature is a
coloured number, and a border around it claims a state the device doesn't have.
A separate axis from the border colours — an attribute uses one or the other.

**Gauge Ring** — the *circular* arc inside the border. Signals **magnitude**:
how bright, how open, how charged. A device can have a Border with no Gauge
Ring (a switch), and only ever has a Gauge Ring when its attribute has bounds.

## Stream Deck

**Key** — one visible instance of an action on the hardware, identified by
`action.id`. Two keys can run the same action with different settings, so
per-key state belongs in a map keyed by `action.id`, never on the action.

**Key Binding** — the rule that a key holds exactly one live subscription:
bound when it appears, replaced when its settings change, released when it
disappears. `RenderedAction` (`src/actions/rendered-action.ts`) enforces it;
subclasses only implement `bind`, which draws and returns the unsubscribe.

**Hold to Confirm** — a Hub Control option: the key acts only on a long press,
while still held, and a tap is refused with the alert.

**Global settings** — the API URL and access token. These live in Stream Deck
*global* settings, never per-action, because there is one hub.
