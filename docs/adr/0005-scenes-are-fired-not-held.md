# Scenes are fired, not held

Hub Control originally covered three targets — mode, HSM state, and scene —
because Hubitat groups them as hub-wide things. But mode and HSM are *states
the hub holds*: a key can render "is the hub in this state now", validate a
saved value against the list of possible states, and detect that value going
stale. A scene has none of that — it is a one-shot activation with no current
value, so its row in the `target.ts` table was mostly dead cells. Scenes moved
to their own **Activate Scene** action, and `HubTarget` narrowed to
`"mode" | "hsm"`.

## Consequences

Users now have keys bound to the Activate Scene action's UUID, so folding
scenes back into Hub Control would break shipped keys — treat the split as
settled, not provisional. A future one-shot hub-wide thing (another "fired,
not held" case) belongs beside Activate Scene, not as a `target.ts` row;
`target.ts` is only for targets with a holdable, renderable state.

Hubitat still has no scene API: a scene activator is a virtual switch whose
driver name mentions "Scene" (`isSceneDevice`), turned on to fire. That
heuristic stayed in `target.ts` as a plain function even though scenes are no
longer a target, because it is hub vocabulary, not action logic.
