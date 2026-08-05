# One table per hub target

Hub Control points a key at a hub mode or an HSM state (scenes were a third
target until ADR-0005 split them out), and each needs four rules: list the
choices, validate a saved value, decide whether that value has gone stale, and
activate it. Spread across switch statements those rules drift — and because
the targets' values all look alike (short strings and integers), a value left
over from one target silently validates against another. `src/hubitat/target.ts`
holds all four rules per target in one table, typed so that adding a target
without all four rules is a compile error. Nothing outside that file should
switch on `HubTarget`.
