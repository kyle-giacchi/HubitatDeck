# Contributing

Thanks for taking an interest. This is a small plugin with a deliberately
small surface — the fastest way to get a change merged is to make it look like
the code already there.

## Getting set up

```
npm install
npm test              # vitest run — the full suite
npx tsc --noEmit      # type-check
npm run build         # rollup -> com.hubitatdeck.plugin.sdPlugin/bin/plugin.js
npm run watch         # rebuild on change
```

Node 24 (what `manifest.json` declares) and Stream Deck software 7.1+. There
is no lint step; `tsc` and the tests are the gate.

You need a real Hubitat hub with the Maker API enabled to exercise anything
end to end. See the setup steps in [README.md](README.md). Tests run without
one — `tests/fixtures/fake-hub.ts` stands in.

## Read these first

- **[CONTEXT.md](CONTEXT.md)** — the glossary. Device, capability, key binding,
  hub target, the connecting window. If a PR uses one of these words to mean
  something else, that's the review comment you'll get.
- **[docs/adr/](docs/adr/)** — the four decisions that shape the codebase:
  - [ADR-0001](docs/adr/0001-one-hub-one-facade.md) — one hub, one facade.
    Actions talk to the `hub` singleton, never to `client.ts` directly.
  - [ADR-0002](docs/adr/0002-hub-command-list-is-the-source-of-truth.md) — the
    hub's own `/devices/{id}/commands` decides what a key can send; our
    capability table only groups them.
  - [ADR-0003](docs/adr/0003-one-table-per-hub-target.md) — mode/HSM/scene
    rules live in one table in `target.ts`. Nothing else switches on
    `HubTarget`.
  - [ADR-0004](docs/adr/0004-vendored-property-inspector-scripts.md) — property
    inspector scripts are vendored in `ui/lib/`, not loaded from a CDN.

If your change contradicts an ADR, that's fine — but write a new ADR arguing
it, in the same file-per-decision format, rather than quietly working around
the old one.

## What a good change looks like

**Prefer a table entry to a branch.** Most of this codebase is data:
`style.ts` maps attribute → unit, bounds, colour, label. `glyph.ts` maps
capability → SVG path. `target.ts` holds the mode/HSM/scene rules. Adding an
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

- `tsconfig.json` covers `src/**/*.ts` only, and vitest transpiles without
  type-checking, so **a type error in a test file fails neither command**.
  Read your test carefully.
- The Maker API returns device `attributes` in two different shapes — an
  object map from `/devices/all`, an array from `/devices/{id}`. `parseDevice`
  handles both, but the fake hub only serves the array shape. If you touch
  parsing, test against a real captured payload.

**Don't commit build output.** Anything under
`com.hubitatdeck.plugin.sdPlugin/bin/` is generated and gitignored.

**Small, focused diffs.** One concern per PR. A refactor and a feature in the
same commit takes three times as long to review.

## Rendering and icons

Key images are SVG strings from `src/render/icon.ts` — no canvas, no DOM. Two
constraints that bite people:

- The bottom ~20px of a key belongs to Stream Deck. All three actions set
  `TitleAlignment: "bottom"`, so the user's own title is drawn there. Drawn
  text stops at y≈112. Naming a key is the title's job.
- `BY_CAPABILITY` in `glyph.ts` is **ordered and first-match-wins**. A dimmer
  reports `Switch` as well as `SwitchLevel`; a battery deadbolt reports
  `Battery` as well as `Lock`. The less specific capability must sit lower.
  Reordering it is a behaviour change — say so in the PR.
- Glyph path data is the one drawn value not passed through `escapeXml`. It is
  safe only because `glyphByName` resolves through the table and returns
  `undefined` for anything else. Never widen that to accept a raw path from
  settings.

## Submitting

Branch off `master`, keep the branch focused, and open a PR describing:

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
