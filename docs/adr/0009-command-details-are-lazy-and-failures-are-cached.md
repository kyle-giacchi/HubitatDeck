# Command details are lazy, and failures are cached

`/devices/all` reports command *names* only. The argument names and types come
from `/devices/{id}/commands`, and enum values from `/devices/{id}`. Fetching
both for every device on connect would multiply the startup cost by the device
count, for data only the property inspector ever shows. So `hub` fetches
**Command Details** only for the device open in a panel, and caches them until
`refresh()` or `dispose()`.

A *failed* fetch is cached too, as `null`. `#sendOptions` runs on every settings
change, and the panel writes settings as the user types. Without the cached
failure, a hub that refuses the request gets the same request again on every
keystroke.

## Consequences

Every consumer must work when the details are absent, which is the common
case: they exist only for the device open in a panel, and only if the hub
answered.

The hub never reports a range. The `{min,max}` entries in `COMMAND_ARGS`
(`src/actions/base.ts`) are ours alone and are what `clamp` enforces. Where the
hub and `COMMAND_ARGS` disagree, the curated entry wins.
