# Coding standards

The rules a reviewer applies to a diff. Each one is a judgement call that `tsc`
and the tests can't make, and each points to where the reasoning lives. Apply
every rule to every changed file. A finding names the rule.

## Architecture

- **One facade.** Actions call the `hub` singleton, never `client.ts`
  (ADR-0001).
- **Tables, not branches.** A new attribute, device type or hub target is an
  entry in `style.ts`, `glyph.ts` or `target.ts`. An `if (attribute === …)` in a
  renderer is a finding. Nothing outside `target.ts` switches on `HubTarget`
  (ADR-0003).
- **Key binding.** An action implements `bind` and does not re-implement
  `onWillAppear` / `onDidReceiveSettings` / `onWillDisappear`. An override calls
  `super`.
- **Generation guard.** In `hub.ts`, every new `await` followed by a state
  write re-checks the generation (ADR-0012). Socket callbacks need no check:
  `configure()` stops the old socket before it can deliver.
- **Panel guard.** An action that awaits before pushing to a panel re-checks
  that the same key's panel is still open. A late reply would otherwise land on
  another key's panel, which saves it as its own.
- **Both transports.** A change to how state reaches a key, device or
  hub-wide, works on the local socket *and* the 30s cloud poll. A cloud lag is
  acceptable when an ADR and `docs/reference.md` both state it. Otherwise add an
  `OPTIMISTIC` entry (ADR-0010).
- **Absent details.** Code that reads Command Details or HSM/mode state works
  when they are `undefined` (ADR-0009, ADR-0011).
- **Global settings.** Credentials and render defaults are global settings,
  never per-action. A render default is read at draw time, not captured in
  `bind`.

## Rendering

Check against [CONTRIBUTING.md § Rendering and icons](CONTRIBUTING.md#rendering-and-icons)
and ADR-0008:

- Binary states follow active accent / notable amber / inactive grey. Red is
  only ever a fault.
- A glyph family added to `VARIANTS` has a matching `ATTRIBUTE_STYLES` entry.
- A `BY_CAPABILITY` reorder is called out as a behaviour change.
- Drawn text stays above y≈112.
- Glyph path data comes only from the table, never from settings.

## Property inspectors

Check against [CONTRIBUTING.md § Property inspectors](CONTRIBUTING.md#property-inspectors):
dependent selects are pushed from the action's `onDidReceiveSettings`, there is
no `getSettings()` inside a `didReceiveSettings` handler, and selects are filled
with `<option>` children. Scripts load from `ui/lib/`, never a CDN (ADR-0004).

## Docs match code

- Every behaviour claim the diff adds to or leaves in `README.md` or
  `docs/reference.md` is true of the code after the diff. Look at the sections
  for the touched actions, not only the changed lines. A user-visible behaviour
  or limit the diff introduces is in `docs/reference.md`.
- A diff that contradicts an ADR either writes a new ADR or is a finding.
- A new domain word is in `CONTEXT.md`, or the diff uses one already there. A
  domain word is one a setting, an exported name or an ADR title is built on.
  Implementation terms (a timer, an event's wire name) are not domain words.

## Tests

- New behaviour has a test that fails without it.
- A Maker API parse change is tested against a real captured payload
  (`tests/fixtures/eventsocket/`, or a direct `parseDevice` test with the
  `/devices/all` map shape).
