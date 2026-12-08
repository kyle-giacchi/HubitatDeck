# Hub Control lights only the active target

A Mode or HSM key used to be lit whenever the hub was reachable, so a "Night" key
looked the same whether or not the hub was in Night. It now lights only when the
hub is in that state. `hub` tracks the current mode name and HSM status from the
socket's `LOCATION` events (`name: "mode"` / `"hsmStatus"`). Every `#refresh()`
seeds them from `/modes` and `/hsm`. Each target's `isActive` rule in
`target.ts` (ADR-0003) compares them with the key's value.

## Consequences

- **HSM reports different words than it accepts.** You send `armAway` and it
  reports `armedAway`; `disarm` is answered by `disarmed` or `allDisarmed`.
  `HSM_REPORTED` in `target.ts` is that mapping. Transient states such as
  `armingAway` match no key, so every HSM key goes dark during the exit delay.
- **The key stores a mode id, and the socket reports a name.** `isActive`
  resolves the id through the cached mode list (`hub.modeName`).
- **A deleted mode is not unknown.** Once a mode list has loaded without the
  key's id, the key draws as missing.
- **Unknown means lit.** `isActive` returns `undefined` when the state hasn't
  been read, for example on a hub without HSM or after a failed read. The key
  then renders lit as before, because a dark key would look like a fault.
- **A separate listener.** Mode and HSM changes notify `hub.onLocation`, not
  `onStatus`. `plugin.ts` and the device keys hang work on `onStatus`, so routing
  location changes through it would redraw every key on every mode change.
- `hub.hsm()` returns the tracked value instead of refetching, so the panel's
  saves on every keystroke cost no requests.
- `setMode` and `setHsm` aren't optimistic. On a cloud hub, a pressed key shows
  the new state at the next poll.
