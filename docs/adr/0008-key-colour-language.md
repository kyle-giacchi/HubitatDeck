# The key colour language

A key has three coloured marks — the square **Border**, the circular **Gauge
Ring**, and the printed reading's **Text Tint** — and until now a single value
painted all three, drawn from a pile of hardcoded palette constants scattered
through `ATTRIBUTE_STYLES`. That made "what does green mean here" unanswerable
without reading the table, and it made the global accent setting a lie on most
devices.

Colour now carries exactly two meanings, and no others:

**Default Accent** — the device is on and nothing is the matter. A lit bulb, a
closed contact, a healthy battery, someone home. One global setting, so a user
themes their whole deck at once. This replaces the hardcoded green wherever it
appeared.

**Threshold Colour** — a reading has crossed into territory worth noticing. A
door open, a leak wet, smoke detected, a battery under its low mark. Configured
per attribute as a **Threshold Ladder**: ordered stages with a direction, each
carrying a colour and optionally a glyph, most-severe stage amber by default.

Everything else colour was doing has been taken away from it. A thermostat's
heating-vs-cooling was orange-vs-blue; it is now carried by the
`thermostatHeat` / `thermostatCool` glyphs alone, which already differed by an
arrow. Mode is a third meaning, and three meanings on one channel makes all
three slower to read than any one of them alone.

**Red is not in this language.** It means only that a key *cannot tell you
anything*: hub unreachable, token refused, device gone. It is not available in
threshold ladders, and a user cannot select it. The argument for allowing it is
real — a battery at 5% arguably earns red, and a fault floods the entire key
face while a threshold strokes an 8px border, so the two are already
distinguishable by shape. It was still rejected: a deck where red sometimes
means "look at this" and sometimes means "this key is lying to you" costs more
than the expressiveness gains. The reservation is the point, not a limitation
waiting to be relaxed.

## Consequences

This supersedes the closing paragraph of ADR-0006. That decision said the
global accent "loses to an attribute accent" — but attribute accents were
returning a literal green, which meant `icon.ts` found a non-empty colour slot
and the global setting never reached a contact sensor, a valve, a shade, or a
healthy battery. ADR-0006's *intent* — one setting recolours every on-state
ring — is what this decision finally delivers; its *ranking rule* was the
mechanism that prevented it. A resting-on attribute now yields to the Default
Accent rather than pre-empting it. Bulb colour, thresholds, and per-key
overrides still rank ahead.

Existing keys change appearance. Locks invert: `locked` was grey and `unlocked`
green, which coloured the notable state as the resting one. Locks now match
contacts and doors — closed is resting, open is worth seeing. Leak sensors go
from blue to amber. Thermostats lose their ring colour entirely. These are
visible on decks already in use, and are the cost of the language being
learnable rather than per-attribute folklore.

Adding an attribute is still a table entry, but the entry now says which of the
two meanings its values carry, rather than naming a colour directly. An
attribute that reaches for a third meaning — a colour that is neither "resting"
nor "crossed a line" — is a signal that it wants a glyph variant instead.
