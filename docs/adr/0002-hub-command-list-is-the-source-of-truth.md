# The hub's command list is the source of truth

A key used to offer only the commands our own `CAPABILITY_COMMANDS` table
mapped from a device's capabilities, which meant any driver-specific command —
and every command on a device whose capabilities we had not tabulated — was
unreachable. `commandsFor` now returns what the hub reports for the device,
and `CAPABILITY_COMMANDS` is demoted to deciding what lands in the "Common"
group and in what order. Nothing is hidden; it is only sorted by how likely it
is to be wanted (Common / More / Advanced Options).

## Jurisdictions

The hub owns **what exists** — which commands a device has, which arguments
they take, and the enum values an argument accepts. We own **what is valid**:
the `{min,max}` ranges in `COMMAND_ARGS` that `clamp` enforces, and the example
text for arguments whose type name does not convey their shape (`setColor`).
These do not overlap. `/devices/{id}/commands` reports argument names and types
but structurally cannot report a range, so the curated table fills a gap rather
than overriding the hub. Edit `COMMAND_ARGS` for a bad range; expect no
ranges from the hub.

## Consequences

This widened what a key may send. `commandsFor` is both the panel's command
list and the check `resolvePress` runs before anything reaches the hub, so that
check now means "does this device report this command", not "did we vet this
command". It is a **staleness** guard — it stops a command saved against a
previously-selected device from firing at the new one — and never a safety
gate. It could not be one: the access token already grants full control of
every device the Maker API app exposes, so a key that can send `on` to a lock
can send `configure` to it too. Do not re-narrow it to a whitelist; that would
silently break keys people have already built.

Command metadata is a separate, lazy fetch (`/devices/{id}/commands` for
arguments, `/devices/{id}` for enum values), made only for the device open in
the property inspector. Every consumer must still work when it is absent —
without it, `commandArg` degrades to exactly the curated-table-only behaviour
that predated this decision.
