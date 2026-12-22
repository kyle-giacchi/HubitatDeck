# Hubitat Deck

Control [Hubitat Elevation](https://hubitat.com/) devices, hub mode, Hubitat
Safety Monitor and scenes from an Elgato Stream Deck. Keys show live device
state: on a local connection they update the moment the hub reports a change.

Requires Stream Deck software 7.1 or later, on Windows 10+ or macOS 12+.

## Install

1. On your hub, go to **Apps** → **Add Built-In App** → **Maker API** and
   select the devices you want on your deck.
2. Download the `.streamDeckPlugin` file from the
   [latest release](https://github.com/kyle-giacchi/HubitatDeck/releases/latest)
   and double-click it.

## Quick example: a light switch key

1. Drag **Simple Switch** onto a key.
2. Paste any of the local sample URLs from the Maker API page into the API URL
   field; the plugin trims it to the base URL. Enter the access token too. You
   only do this once, for all keys.

   ```
   API URL:       http://192.168.1.2/apps/api/9
   Access token:  xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
   ```

3. When the **Hub** line reads *Connected*, pick your light under **Device**.

Press the key to toggle the light. The ring is coloured when it is on and grey
when it is off.

Use the local URL: with a cloud URL, keys can lag by up to 30 seconds. Treat the
access token like a password; it controls every device you selected.

## Actions

| Action | What it does |
| --- | --- |
| **Simple Switch** | Toggle an on/off device or push a button |
| **Advanced Device Setup** | Show any reading; send any command on press or long press |
| **Hub Control** | Set the hub's mode, or arm/disarm Safety Monitor |
| **Activate Scene** | Fire a Hubitat scene |

## If a key shows a problem

| Key | Meaning |
| --- | --- |
| **SETUP** | API URL, access token or device not set yet |
| **AUTH** | The hub rejected the access token |
| Dimmed, slashed | The hub could not be reached |
| **?** | The device no longer exists on the hub |

## More

- [Reference](docs/reference.md): settings, icons and colour rules
- [Contributing](CONTRIBUTING.md): build, test and debug

## Credits

[MIT licensed](LICENSE). An independent rewrite of
[ripnet/streamdeck-hubitat](https://github.com/ripnet/streamdeck-hubitat).
Hubitat is a trademark of Hubitat, Inc.; this project is not affiliated with or
endorsed by them.
