# Vendored property-inspector scripts

The property inspectors load `streamdeck-browser.js` and `sdpi-components.js`
from `com.hubitatdeck.plugin.sdPlugin/ui/lib/` rather than from a CDN, which is
the documented and more obvious path. Two reasons: the panel that holds the
user's access token must work on an offline or DNS-filtered network, and a
CDN-hosted dependency can change version underneath a shipped plugin. The
sdpi-components v3 CDN URL also 404s today, so the obvious path is not
available in any case.

Both files are unmodified upstream builds. To update, replace the file and
record the new version in `docs/reference.md` — do not re-point these at a CDN.
