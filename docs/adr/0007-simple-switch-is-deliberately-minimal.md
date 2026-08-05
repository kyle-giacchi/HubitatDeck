# Simple Switch is deliberately minimal

Simple Switch is a strict subset of Device Control — pick a device, press to
toggle — and that is its entire value: the common case gets a panel with
nothing to configure. It is a separate action rather than a Device Control
preset because a preset still shows the full panel, and because its UUID is
now shipped, so merging it away would break existing keys.

The explicit no: it never grows *behaviour* options — no command picker, no
long press, no value cycling. A key that needs one of those graduates to
Device Control, which already does all of it. The shared **Appearance**
options (icon, border colour, ring gauge) are fine — they change how the key
looks, not what a press does.
