# Contributing

Thanks for taking an interest. This is a small plugin with a deliberately
small surface — the fastest way to get a change merged is to make it look like
the code already there.

## Getting set up

```
npm install
git config core.hooksPath .githooks   # pre-commit: typecheck + tests
npm test              # vitest run — the full suite
npm run typecheck     # tsc --noEmit over src and tests
npm run build         # rollup -> com.hubitatdeck.plugin.sdPlugin/bin/plugin.js
npm run watch         # rebuild on change
npm run reload        # build, then make Stream Deck actually load it
```

Node 24 (what `manifest.json` declares) and Stream Deck software 7.1+. There
is no lint step; `tsc` and the tests are the gate. `.githooks/pre-commit` runs
both against the *staged* commit (unstaged and untracked work is stashed for
the run), and CI (`.github/workflows/ci.yml`) runs them again on every push and
PR.

You need a real Hubitat hub with the Maker API enabled to exercise anything
end to end. See the setup steps in [README.md](README.md). Tests run without
one — `tests/fixtures/fake-hub.ts` stands in.

## Read these first

- **[CONTEXT.md](CONTEXT.md)** — the glossary. Device, capability, key binding,
  hub target, the connecting window. If a PR uses one of these words to mean
  something else, that's the review comment you'll get.
- **[docs/adr/](docs/adr/)** — the decisions that shape the codebase:
  - [ADR-0001](docs/adr/0001-one-hub-one-facade.md) — one hub, one facade.
    Actions talk to the `hub` singleton, never to `client.ts` directly.
  - [ADR-0002](docs/adr/0002-hub-command-list-is-the-source-of-truth.md) — the
    hub's own `/devices/{id}/commands` decides what a key can send; our
    capability table only groups them.
  - [ADR-0003](docs/adr/0003-one-table-per-hub-target.md) — mode/HSM rules
    live in one table in `target.ts`. Nothing else switches on `HubTarget`.
  - [ADR-0004](docs/adr/0004-vendored-property-inspector-scripts.md) — property
    inspector scripts are vendored in `ui/lib/`, not loaded from a CDN.
  - [ADR-0005](docs/adr/0005-scenes-are-fired-not-held.md) — scenes are fired,
    not held: Activate Scene is its own action, not a hub target.
  - [ADR-0006](docs/adr/0006-global-accent-colour-replaces-the-on-green-everywhere.md) —
    the global accent colour replaces the built-in on-green everywhere, not
    just on value-less buttons.
  - [ADR-0007](docs/adr/0007-simple-switch-is-deliberately-minimal.md) — Simple
    Switch never grows behaviour options; that's Device Control's job.
  - [ADR-0008](docs/adr/0008-key-colour-language.md) — the key colour
    language: border, gauge ring and text tint each mean one thing.
  - [ADR-0009](docs/adr/0009-command-details-are-lazy-and-failures-are-cached.md) —
    command argument details are fetched per device, on demand, and a failure
    is cached on purpose.
  - [ADR-0010](docs/adr/0010-local-hubs-stream-cloud-hubs-poll.md) — local
    hubs stream over the event socket, cloud hubs poll every 30s. Both must
    work.
  - [ADR-0011](docs/adr/0011-hub-control-lights-only-the-active-target.md) —
    Hub Control keys light only when the hub is in their mode/HSM state.
  - [ADR-0012](docs/adr/0012-reconfigure-is-generation-guarded.md) — every
    async continuation in `hub.ts` re-checks its generation before writing.

If your change contradicts an ADR, that's fine — but write a new ADR arguing
it, in the same file-per-decision format, rather than quietly working around
the old one.

## What a good change looks like

**Prefer a table entry to a branch.** Most of this codebase is data:
`style.ts` maps attribute → unit, bounds, colour, label. `glyph.ts` maps
capability → SVG path. `target.ts` holds the mode/HSM rules. Adding an
attribute, a device type, or a hub target should be one entry in one table.
If you find yourself writing `if (attribute === …)` in a renderer, the table
is the place that change belongs.

**Keep the layers apart.** `src/render/*` is pure — strings in, SVG string
out, no I/O and no SDK. `src/hubitat/*` owns the network. `src/actions/*`
wires them together and extends `RenderedAction`, which owns the
one-subscription-per-key lifecycle. Don't re-implement `onWillAppear` /
`onDidReceiveSettings` / `onWillDisappear` in an action; override and call
`super` if you need extra teardown.

**Ship the test with the change.** Every module has a matching file under
`tests/`. New behaviour needs a test that fails without it. Two things worth
knowing:

- Vitest transpiles without type-checking, so `npm test` alone will not catch
  a type error in a test. `npm run typecheck` covers `src/**` and `tests/**`
  and is what the pre-commit hook runs.
- The Maker API returns device `attributes` in two different shapes — an
  object map from `/devices/all`, an array from `/devices/{id}`. `parseDevice`
  handles both, but the fake hub only serves the array shape. Reading only
  the array form fails silently: every device parses with zero attributes. If
  you touch parsing, test against a real captured payload.
- Event-socket frames are tested against real captures in
  `tests/fixtures/eventsocket/*.jsonl`. Record more with
  `node scripts/capture-events.mjs <hub-ip>` (change mode and arm HSM while it
  runs), and review the file for device names before committing it.

**Don't commit build output.** Anything under
`com.hubitatdeck.plugin.sdPlugin/bin/` is generated and gitignored.

**Small, focused diffs.** One concern per PR. A refactor and a feature in the
same commit takes three times as long to review.

## Debugging a live plugin

**A rebuild is not a reload.** `npx streamdeck restart` and `npm run watch`'s
auto-restart can both report success while the old bundle keeps running. Use
`npm run reload`: it builds, kills the plugin's node process (Stream Deck
respawns it in a few seconds), and waits for the respawned plugin to write to
`com.hubitatdeck.plugin.sdPlugin/logs/com.hubitatdeck.plugin.0.log`, then
prints the tail. With the plugin folder symlinked into Stream Deck's
`Plugins` folder, that is the live log.

`console.log`/`console.error` never reach that log. Use `streamDeck.logger`
for anything you need to see.

The manifest ships without `Nodejs.Debug`. To attach an inspector locally, add
`"Debug": "enabled"` to the `Nodejs` block — don't commit it.

`streamdeck validate` may reject `manifest.json`'s `Nodejs.Version: "24"` —
`@elgato/schemas` lags and only allows `"20"`. That specific error is schema
lag, not a bug to fix.

## Property inspectors

The panels under `ui/` have two traps that cost hours if you don't know them:

- **A panel never sees its own `setSettings`** — Stream Deck delivers that
  write to the plugin only. A select whose contents depend on another select
  is refreshed by the *action* pushing `sendToPropertyInspector` from its
  `onDidReceiveSettings`, not by the panel itself.
- **The plugin's own reads and writes fire no settings event** (SDK 3). After
  its `setSettings`, redraw with `save()`; at startup, use what
  `getGlobalSettings()` returns.
- **Never call `getSettings()` from a `didReceiveSettings` handler** — the
  reply *is* a `didReceiveSettings` event, dispatched to every subscriber. It
  loops.
- `sdpi-select`'s `dataSource` attribute is an event *name* the component
  fetches with, not an array. To fill a select from data the panel already
  holds, write `<option>` children (`setOptions()` in `ui/setup.js`).

## Rendering and icons

Key images are SVG strings from `src/render/icon.ts` — no canvas, no DOM. Two
constraints that bite people:

- The bottom ~20px of a key belongs to Stream Deck. All five actions set
  `TitleAlignment: "bottom"`, so the user's own title is drawn there. Drawn
  text stops at y≈112. Naming a key is the title's job.
- `BY_CAPABILITY` in `glyph.ts` is **ordered and first-match-wins**. A dimmer
  reports `Switch` as well as `SwitchLevel`; a battery deadbolt reports
  `Battery` as well as `Lock`. The less specific capability must sit lower.
  Reordering it is a behaviour change — say so in the PR.
- Read global render settings (e.g. the default accent colour) at *draw* time,
  not bind time — a value captured in `bind` goes stale when the user changes
  it, because no settings event reaches an already-bound key. The hub notifies
  accent-colour listeners so bound keys redraw.
- A glyph without an `ATTRIBUTE_STYLES` entry is half a feature. `glyph.ts`
  decides the *shape*, `style.ts` decides the ring colour and the printed word.
  Adding a glyph family to `VARIANTS` without a matching entry in
  `ATTRIBUTE_STYLES` gets you a key that changes shape and rings nothing, which
  is exactly what happened to the eight alarm sensors. Add both.
- **Active accents, notable alerts, inactive greys.** One rule runs through
  every binary state in `ATTRIBUTE_STYLES`, and it is settled — changing it
  needs a justification in the PR, not a preference:
  - **Active** (`switch` on, `valve` open, `presence` present, `lock` locked,
    `windowShade` open) returns `RESTING_ACCENT`, the marker `deviceIconState`
    swaps for the user's Default Accent. Never a literal colour — returning one
    fills the slot and locks the global setting out, which is the bug ADR-0008
    was written for.
  - **Notable** (`contact` open, `door` open, `lock` unlocked, motion detected,
    a wet leak sensor, any fired alarm flag) returns `ACCENT.warn`.
  - **Inactive** (`switch` off, closed door/window/shade/valve, motion clear,
    leak dry, every quiet alarm flag) returns **`ACCENT.off`** — grey, and
    grey *outright*. Do not return `undefined` for it. An empty slot is filled
    by the Default Accent fallback in `deviceIconState`, so a closed window and
    a clear smoke detector end up wearing the on-state colour, and a deck where
    every quiet sensor is lit is one where the sensor that fired goes unnoticed.
  `undefined` means only "this reading is not a state at all" — a plain number
  with no bounds. Gradient attributes are the documented exception: `temperature`
  spends its colour on the text via `tintsText` (and is excluded from the accent
  fallback for that reason), and `battery` colours by its **Threshold Ladder**.
- **A per-key colour override fills the on-state slot; it never paints over the
  rule.** `accentStyle: "custom"` (**Override On Color**) resolves into
  `onColor` in `deviceIconState`, the same variable the global Default Accent
  feeds, and that is the *only* place it is applied. It therefore recolours the
  active state — including standing a bulb's own colour down, since both answer
  "what colour is this key when it's on" — and leaves inactive grey and notable
  amber exactly where they were. Do not reintroduce an override that assigns
  `state.color` at the end of the function: that is what put the on-state colour
  on an away presence sensor and a closed window. Only `"none"` clears the ring
  wholesale, and it has to clear `state.on` and `state.textColor` with it or
  `accent()` falls back to on/off and rings the key anyway.
- **Red is only ever a fault**, and `tests/render/style.test.ts` enforces it
  over the whole table. No attribute accent may return `ACCENT.error` — not a
  flat battery, not a firing smoke alarm. Red means "this key cannot tell you
  anything"; a key that is red for an outage and red for a fire says neither.
- **Only the event socket reports units.** `HubEvent.unit` is where
  `Device.units` comes from; the REST device list carries none, so units fill in
  as devices report and never arrive at all on a cloud connection.
  `DeviceStore.replaceAll` deliberately carries them across a re-read — dropping
  them would reset a Celsius hub to Fahrenheit on every reconnect and cloud
  poll. The user's global `temperatureUnit` overrides all of it.
- Glyph path data is the one drawn value not passed through `escapeXml`. It is
  safe only because `glyphFor` resolves an `iconStyle` override through the
  table (`override in GLYPHS`) and ignores anything else. Never widen that to
  accept a raw path from settings.

## Submitting

Branch off `active-development` — that is where work lands; `master` is the
release branch, cut from it. Keep the branch focused, and open a PR (targeting
`active-development`) describing:

1. What changed and why.
2. How you tested it — including whether you ran it against a real hub, and
   which device types.
3. Anything an ADR or `CONTEXT.md` should learn from it.

Bug reports are just as welcome as code. Include your hub firmware version,
whether you're on a local or cloud Maker API URL, and the relevant lines from
`com.hubitatdeck.plugin.sdPlugin/logs/`.

## Security

The Maker API access token grants full control of every device the app
exposes. Never paste one into an issue, a test fixture, or a log excerpt.
