# Improvement options — research audit, 2026-08-04

Three-way audit (architecture/maintainability, configuration UX, tooling).
Consensus: the bones are solid — table-driven style/glyph/target modules, the
RenderedAction hierarchy, and the connection-status UX all held up. The items
below are the real remaining gaps. Effort: S/M/L. Status per item: unclaimed
until marked.

## Easier to configure (end-user impact)

### Top tier

1. **Device dropdown search/filter** (M) — *done 2026-12-21*
   A hub with 100+ devices meant scrolling one huge native dropdown. A
   **Search** box, implemented once in `ui/setup.js`, filters by name and
   room/group on every panel with a device picker. It is never saved, and the
   selected device stays listed.

2. **Human-readable command names** (S) — *done 2026-08-05*
   The On Press dropdown shows raw driver camelCase (`setColorTemperature`,
   `setHeatingSetpoint`). Curated label map for the ~20 known commands in
   `src/actions/base.ts` (`commandOptions`, label at line ~105), falling back
   to de-camelCasing.

3. **Color picker for `setColor`** (M) — *done 2026-08-05*
   The Value box for a color bulb asked for hand-typed JSON. Now a swatch and
   a hex field share the Value row (`valueField` in `ui/device-control.html`),
   the picker seeded from the bulb's current colour; `hexToHsv` in `icon.ts`
   builds Hubitat's 0–100 map at press time. Saved JSON migrates to hex once.
   Fixed alongside: a bulb in CT mode rendered its stale `hue`/`saturation`
   instead of its colour temperature.

4. **Keys flash red↔normal while the hub is down** (S) — *done 2026-08-05*
   `src/hubitat/events.ts:70` emits `"connecting"` on every retry;
   `icon.ts:260-268` renders that as healthy, so the deck strobes
   offline→ok→offline every 2–30s during an outage. Fix: don't downgrade
   `"offline"` to `"connecting"` on retries (socket status handler in
   `hub.ts` `#start`, ~131-139). Also stops the doubled panel-nudge push from
   `plugin.ts:36-38`.

### Second tier

5. **Cloud-URL feedback** (S) — *done 2026-12-21*
   Pasting the cloud URL showed plain green "connected" with no hint updates
   lag 30s. The Hub line now says "Cloud URL: updates every 30 s".

6. **Group the attribute dropdown** (S)
   Device Status sorts styled attributes first but a weather driver's ~90
   attributes read as one flat list. `setOptions` already renders optgroups —
   send `group: "Common"` / `"Other"` from `attributesFor`'s two halves
   (`src/actions/device-status.ts:66-71`).

7. **Simple Switch missing the Icon picker** (S)
   `SimpleSwitchSettings` includes `iconStyle` and the render path handles it,
   but `ui/simple-switch.html` has no Icon item and the push sends no
   `glyphs`. Copy-in from the other panels.

8. **Move global accent color out of the Hub block** (S)
   "Default On Accent Color" lives inside the collapsed credentials
   `<details>` (`ui/setup.js:126`). Move it into each panel's Appearance
   group (still writing the same global setting).

9. **Refresh button feedback** (S)
   ↻ disables for a flat 2s regardless of outcome (`ui/setup.js:138-144`).
   Re-enable on the actual options push with a brief "re-read N devices"
   flash.

10. **README drift** (S)
    README (lines ~95-104) describes Hub Control's dropdown as "Control"
    offering Mode/HSM/Scene — panel says "Function", scenes moved to the
    separate Activate Scene action (undocumented), and "the three actions"
    should be five.

11. **Hub Control has no Appearance options** (M)
    `ui/hub-control.html` has only Custom Icon — no Border/Ring Color, so a
    mode key can't get a fixed accent and the green "on" ring can't be turned
    off. Decide deliberate vs. gap.

## Easier to manage (maintainability + tooling)

### Top tier

12. **Hub failures are invisible in the log** (S/M) — *done 2026-08-05*
    Every failure path either swallows the error — `hub.ts:157-168`
    (`#refresh`), `241-250` (`send`), `201` (`deviceDetails`), `271`, `286`
    (`modes`/`hsm`) — or uses `console.error`
    (`events.ts:109-110`, `hub.ts:327`, `store.ts:76`), which never reaches
    the plugin log. `client.ts` builds good messages ("Hubitat returned
    500…") and they're discarded, so DNS failure, timeout, and 500 all
    collapse to a silent `offline`. Log via `streamDeck.logger` at each
    swallow point (tiny injected logger if `src/hubitat/` should stay
    SDK-free for tests). Highest payoff per line in the repo.

13. **Script the rebuild-vs-reload dance** (S)
    The kill-stale-process/verify-fresh-PID recipe lives only as CLAUDE.md
    prose. `scripts/reload.ps1` + `"reload": "npm run build && powershell
    -NoProfile -File scripts/reload.ps1"`, failing loudly if a fresh PID
    never appears.

14. **Type-check tests** (S) — *done 2026-08-05*
    `tsconfig.json` includes `src/**/*.ts` only; vitest transpiles without
    checking. Add `tests/**/*.ts` to include and scope Rollup's
    `typescript()` plugin to `src/**` — no second tsconfig. Add a
    `"typecheck"` script.

15. **Pre-commit gate** (S) — *done 2026-08-05*
    No remote, no CI, commit-every-change workflow — nothing runs the suite
    automatically. Tracked `.githooks/pre-commit` running
    `tsc --noEmit && vitest run` + `git config core.hooksPath .githooks`.
    No husky.

### Second tier

16. **fake-hub should serve the map attribute shape** (M)
    `tests/fixtures/fake-hub.ts` serves only the array shape, so the riskier
    `/devices/all` map-shape parse path (quoted numbers, metadata keys mixed
    in) is covered only by direct `parseDevice` unit tests. Serve a real
    captured map payload on `/devices/all`, keep array on `/devices/{id}` —
    mirrors the real hub, closes the hole in every existing test.

17. **Small dedup/cleanup refactors** (S each)
    - Device-option list build copy-pasted across all four `sendOptions`
      (`device-control.ts:172-176`, `device-status.ts:66-70`,
      `activate-scene.ts:37-43`, `simple-switch.ts:46-56`) → one
      `deviceOptions(filter?, group?)` helper.
    - Stale-setting prune duplicated, comment and all, between
      `device-control.ts:134-167` and `device-status.ts:51-58` → shared
      `pruneStale` helper keeping the blip-guard rule in one place.
    - `hub.hsm()` (`hub.ts:285-287`) fires a live request on every keystroke;
      `modes()` got a TTL cache, HSM didn't. Same three-line pattern.
    - Failed-vs-never-fetched device details: `cachedDeviceDetails`
      (`hub.ts:47,189-191`) erases the stored `null`/absent distinction,
      forcing the `refine` flag workaround in `device-control.ts:121-128`.
      Return `DeviceDetails | null | undefined`; delete `refine`.
    - Dead code: `HubitatClient.isCloud` (`client.ts:155-157`),
      `OptionRequest` export (`panel.ts:51`). (`store.listenerCount` /
      `hasSubscribers` look dead but are test hooks — leave.) *Resolved
      2026-12-21: `Hub.isCloud` uses the first, the second is removed.*
    - `rendered-action.ts:120-123,150-154`: two `as S` casts deleted by
      tightening the generic bound to `JsonObject & { customIcon?: string }`.

18. **Release/packaging** (S)
    No `pack` script (`@elgato/cli` already installed —
    `streamdeck pack com.hubitatdeck.plugin.sdPlugin` is one line). Version
    `1.0.0.0` isn't semver and lives in both `package.json` and
    `manifest.json` — make manifest the single source (`package.json` is
    private). README:44 points at a GitHub Releases page with no remote.
    Note the known `Nodejs.Version: "24"` validate schema-lag error near the
    pack script so nobody "fixes" it.

19. **Lint/format** (S)
    No formatter; tabs-vs-spaces drift already exists (`rollup.config.mjs` /
    `tsconfig.json` tabs, `vitest.config.ts` spaces). One dev dependency
    (Prettier or Biome), a `"lint"` script, wired into #15's hook. Skip
    ESLint.

20. **Settings-compatibility convention** (S)
    Every settings read is defensively fallback'd, but a field rename would
    silently wipe configured keys with no migration marker. One line in
    CLAUDE.md: settings keys are append-only — never rename, only add and
    keep reading the old name.

21. **Housekeeping** (S/M)
    - CLAUDE.md references `.scratch/` issue tracker that doesn't exist on
      disk — create it or soften wording to "created on first use".
    - Outdated dev deps: `@rollup/plugin-node-resolve` 15→16, `vitest` 2→4,
      `typescript` 5→7 (own small migration). `@types/node` deliberately
      tracks manifest `Nodejs.Version: "24"` — leave pinned.

## Recommended first batch

#12, #4, #2, #14 and #15 are done (2026-08-05). #13 (reload script) was left:
the CLAUDE.md recipe works and nothing has been paged by it twice yet. #10
(README drift) was already fixed by the docs pass in `bed0ed3`/`9ddc7ef`. #3
(color picker) is done, and so are #1 (device filter) and #5 (cloud-URL
feedback), both 2026-12-21.
