# One table per hub target

Hub Control points a key at a hub mode or an HSM state (scenes were a third
target until ADR-0005 split them out), and each needs the same rules: name
itself, list the choices, report the current one, validate a saved value, say
whether it is stale or active, and activate it. Spread across switch statements those rules drift — and because
the targets' values all look alike (short strings and integers), a value left
over from one target silently validates against another. `src/hubitat/target.ts`
holds every rule per target in one table, typed so that adding a target
without all of them is a compile error. The panel draws the list it is sent. Nothing outside that file should
switch on `HubTarget`.
