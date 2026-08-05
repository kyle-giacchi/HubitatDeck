# The global accent colour replaces the on-green everywhere

The global **Default On Accent Color** setting stands in for the built-in
"on" green on *every* on-state device — a switch, lock, or shade with nothing
more specific to say rings in it — not only on value-less devices such as bare
buttons. It originally applied to the buttons alone, and a test asserted it
did **not** touch switches; that test was deliberately deleted when the scope
widened, because one setting recolouring every action's on-state ring is what
a user changing "the on colour" expects. Do not re-narrow it — the narrower
behaviour is the bug this decision fixed, not a safer default.

The colour still loses to anything more specific: a bulb's own colour, an
attribute accent or tint, and any per-key **Border Color** override all rank
ahead of it (`icon.ts` fills it last, only into an empty slot).

**Superseded in part by ADR-0008.** That ranking is what stopped this decision
from working: a *resting* attribute accent returned a literal green, so the
slot was never empty and the global setting never reached a contact sensor, a
valve, a shade, or a healthy battery. A resting-on attribute now yields to the
global accent. The rest of the ranking — bulb colour, thresholds, per-key
overrides — is unchanged.
