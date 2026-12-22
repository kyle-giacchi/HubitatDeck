# Hubitat for Stream Deck

Control [Hubitat Elevation](https://hubitat.com/) devices, hub mode, Hubitat
Safety Monitor, and scenes from a Stream Deck. Keys show live device state —
switches, dimmers, locks, thermostats, bulbs, and sensors update the moment
the hub reports a change, without polling every key.

Requires Stream Deck software 7.1 or later.

## Setup: the Hubitat Maker API

This plugin talks to your hub through Hubitat's built-in **Maker API** app,
not the cloud portal.

1. On your Hubitat hub's web UI, go to **Apps** → **Add Built-In App** →
   **Maker API**.
2. Select every device you want to control or monitor from a Stream Deck key.
3. Under **Application Details**, note two values:
   - The **local URL** (looks like `http://192.168.1.2/apps/api/9`) — this is
     the API URL the plugin needs.
   - The **Access Token** (a long string of letters and numbers). Treat it
     like a password: it grants full control of every device the app exposes.

Enter the API URL and access token once, in any key's property inspector —
they are shared global settings, so every Hubitat key on your Stream Deck
uses the same hub connection. You can paste one of the sample URLs the Maker
API page lists verbatim (`…/apps/api/9/devices?access_token=…`); the plugin
trims it back to the base URL for you.

The **Hub** line in the property inspector reports what happened: how many
devices your Maker API app exposes (all of them, not only the ones the open
panel lists), or which of the two values needs fixing. On a cloud URL it also
says updates come every 30 s. The device and
command dropdowns fill in on their own once it reads *Connected* — there is
no need to close and reopen the panel.

**Use the local URL, not the cloud URL.** A local URL lets the plugin open a
live event socket to the hub, so keys update instantly. A cloud URL
(`*.hubitat.com`) has no event socket available to it and falls back to
polling the hub every 30 seconds instead — device state on the key can lag
by up to that long. That includes Hub Control: after you press a Mode or
Safety Monitor key, it lights at the next poll. A lock key likewise changes
only once the hub reports the lock's new state, so on a cloud URL it can take up
to 30 seconds; pressing a toggle key again before then repeats the same command.

## Installing the plugin

Download the latest `.streamDeckPlugin` file from this repository's
[Releases](../../releases) page and double-click it. Stream Deck will install
it and prompt you to restart the app if needed.

## Actions

### Advanced Device Setup

Show any Hubitat device on a key and, optionally, send a command when it is
pressed. Both halves are optional: leave the command unset for a read-only
temperature or battery key, leave the attribute unset for a plain switch key
that draws the device's own on/off state. Configure:

- **Device** — picked from the devices your Maker API app exposes. Type in
  **Search** above it to narrow the list by name or room; the selected device
  stays listed. Simple Switch and Activate Scene have the same box.
- **Attribute** — which reading to draw. Leave it on Automatic to show the
  device's own primary state — the reading its main capability names, so a
  bulb draws its level, a lock its locked/unlocked ring, a thermometer its
  temperature;
  pick one to show a specific value instead — temperature, battery, a sensor
  reading, or any of the dozens of fields a chatty driver reports.
- **Currently** — the live reading behind the chosen attribute, so you can
  confirm the pair without going to look at the key.
- **Show Attribute as text** — print the reading as text over the icon
  (Automatic shows text only for a numeric reading; Icon only never prints
  it).
- **Text Size**, **Decimals** — shown only once text is guaranteed. Decimals
  applies to a numeric reading only.
- **Temp Unit** — which scale this device's reading is *already on*. Most
  drivers say so themselves and Automatic defers to the global **Temperature
  Units** setting; a cloud or weather driver often reports a bare number with
  no unit at all, and this is where you tell the plugin which it is. It
  decides how the reading is coloured, warm to cool.
- **Unit Label** — what gets printed after a temperature: `72°`, `72°F`, or
  `72°C`. This one never changes the number or the colour, only the suffix,
  so a thermostat key reading `72°` can sit beside a weather key reading
  `72°F`. Temperature only — every other unit belongs to the attribute, not
  to you.
- **On Press** — Nothing (a display-only key), Toggle (on/off or lock/unlock),
  send a specific command with a value, or cycle through a list of values
  (e.g. brightness levels) each press.
  Listed values are held to the command's range, and a reading within 1% (or
  1) of one counts as it.
- **On Long Press** — an optional second command, sent on a long press
  instead of a tap. With none set, holding the key does the same as a tap.
  Tip: for a key that is risky to hit by accident, set **On Press** to Nothing
  and **On Long Press** to Unlock, Open or Toggle, so only a hold sends.
- **Custom Icon** — an optional image shown on the key instead of the
  generated one.

The Command list offers everything the hub reports for the chosen device,
grouped by how likely you are to want it:

- **Common** — the on/off, level, colour, and setpoint commands that suit the
  device's capabilities, plus Toggle.
- **More** — everything else the driver exposes.
- **Advanced Options** — `configure`, `refresh`, `ping`, `initialize`, `poll`.
  Nothing is hidden; a Refresh key for a sleepy battery sensor is a fine thing
  to build.

Commands that take a fixed set of values — a thermostat mode, a fan speed —
show a dropdown of the values the hub accepts rather than a text box. Commands
that take no value show no Value field at all.

### Simple Switch

A one-field version for the common case: pick a button or on/off device and
press the key to toggle it. No attribute, no command list, no long press —
just **Device** and the shared Appearance options below.

### Hub Control

Set the hub's **Mode** or arm/disarm **Hubitat Safety Monitor** with one
press. The key shows whether the hub is currently in the chosen state, ringed in
your **Default On Accent Color** when it is. If you
delete a mode in Hubitat, a key still set to it shows as missing within about a
minute (30 seconds on a cloud URL).

- **Function** — Hub Mode or Safety Monitor.
- **Set To** — the specific mode or HSM state, populated from your hub once
  Function is chosen.
- **Hold to Confirm** — off by default. When on, the key acts only once you
  have held it for half a second; a tap sends nothing and shows the alert.
  Useful for disarming. Inside a multi-action there is nobody to hold the key,
  so it acts at once.
- **Custom Icon** — an optional image shown on the key instead of the
  generated one.

### Activate Scene

Fire a Hubitat scene (a "Scene Activator" virtual switch) with one press.
Unlike a mode or HSM state, a scene isn't something the hub stays *in* — it
fires and is done — so it is its own action rather than a Hub Control option.

- **Scene** — picked from the scene activators your Maker API app exposes.
- Plus the shared Appearance options.

## Key states

Without a custom icon a key draws a built-in glyph chosen from the device's
capabilities — a bulb for anything dimmable or colour-capable, a lock, an
On/Off switch, a door, a leak sensor, and so on. A custom icon always replaces
it.

A device that only relays a number — weather, pressure, energy — gets no glyph
at all. The reading is the key.

The ring around a key carries state, and one rule runs through all of it: the
active state gets a colour and the inactive state goes grey. A switch that is on
rings in your accent colour and off rings grey; so does a valve, a shade, a
presence sensor that is home, and a lock that is locked. Anything worth
noticing rings amber instead — an unlocked lock, an open door or window, motion
while it is detected, a wet leak sensor, and smoke, carbon monoxide, sound,
vibration, shock, or tamper once they fire. When those same sensors are quiet
they are grey, not lit: a deck where every quiet sensor wears the accent colour
is a deck where the one that fired goes unnoticed. A colour bulb overrides all
of it and rings in its own colour, and a plain number with nothing notable to
say draws no ring at all.

Red is reserved for faults, alarms included. A key that goes red when the hub is
unreachable *and* red when a smoke detector fires can only mean "something", so
a firing alarm says so with its glyph, its reading, and an amber ring instead.

Percentages draw an arc as well as a number — battery, humidity, and a dimmer's
level. Illuminance uses a logarithmic arc, because a linear one sits at zero for
every indoor reading. Temperature colours the number instead: blue at 32°,
white at 70°, orange at 90° and up. That scale is Fahrenheit, converted from
Celsius when the reading is on that scale — see **Temperature Units** below.

All of it can be overruled per key, under **Appearance**: **Icon** picks a
specific glyph or none, **Color Method** sources the ring and icon colour from
Global Settings, from an **Override On Color** (the **Active Color** well), or
turns colour off entirely. Override On Color replaces the accent for *this key
only* — it stands in for the global Default On Accent Color rather than
painting over everything, so the key still greys when its device goes inactive
and still goes amber when something is notable. **Border** decides only whether
the ring is drawn — Active On (the
default, same as before), Always On, or Off — and **Gauge Ring** turns the arc
off. Every one defaults to Automatic. How the *reading* prints — whether at
all, how big, to how many decimals, on which scale and with which suffix —
sits with the attribute it describes, up under **Device**.

The hub's global settings (next to the API URL and access token) include a
**Default On Accent Color** — the colour "Automatic" and "Global Settings"
Color Method use for any device that is on, in place of the built-in green.

They also include **Temperature Units**, which decides how a temperature is
coloured — 21 is a warm room in Celsius and a freezing one in Fahrenheit, and
there is nothing in the number to tell them apart. On **Automatic** each device
is read on the scale it reports; Hubitat states that only over the local event
socket, so a device that has not reported since Stream Deck started, and every
device on a cloud connection, falls back to Fahrenheit. Setting Fahrenheit or
Celsius explicitly overrides all of that.

One global setting cannot describe two devices on different scales, though —
a hub on Fahrenheit alongside a weather driver reporting Celsius. That is what
the per-key **Temp Unit** is for: it names the scale for one device and beats
the global setting. Leave it on Automatic and the global setting applies as
before. What gets *printed* is separate again — see **Unit Label**.

Keys are labelled with the Stream Deck's own title field (right-click the key
→ *Title*), which is drawn along the bottom of the image, so nothing the plugin
draws goes there.

Every action shows one of four states when something is wrong, so a glance
tells you what to fix:

| State | Meaning |
| --- | --- |
| **SETUP** | API URL / access token / device not yet configured |
| **AUTH** | The hub rejected the access token |
| Dimmed, slashed | The hub could not be reached |
| **?** | The configured device no longer exists on the hub |

A failed command (e.g. the hub rejects a press) briefly flashes the
Stream Deck's built-in alert (⚠) on that key.

## Vendored property-inspector scripts

The property inspectors load their two browser libraries from
`com.hubitatdeck.plugin.sdPlugin/ui/lib/` rather than a CDN, so the panel that
holds your access token works on an offline or DNS-filtered network and cannot
silently change version underneath you. Both are unmodified upstream builds:

| File | Source | Version |
| --- | --- | --- |
| `streamdeck-browser.js` | npm `@elgato/streamdeck`, `dist/browser.js` | 1.2.1 |
| `sdpi-components.js` | `https://sdpi-components.dev/releases/v3/sdpi-components.js` | 3.0.2 |

To update, replace the file and record the new version here.

## Credits and trademarks

This plugin is an independent rewrite of
[ripnet/streamdeck-hubitat](https://github.com/ripnet/streamdeck-hubitat)
(MIT licensed) for the current Stream Deck SDK — it shares no code with the
original, but the idea and some naming choices are drawn from it.

"Hubitat" and the Hubitat logo are trademarks of Hubitat, Inc. This project
is not affiliated with or endorsed by Hubitat, Inc.; the name is used only to
identify the hub this plugin integrates with.
