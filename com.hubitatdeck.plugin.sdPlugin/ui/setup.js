// Shared first-run block for all three property inspectors: the global
// credential fields, a live connection status line, and the re-request that
// fires when the hub finishes connecting. Injected rather than copied so the
// three panels cannot drift apart.
//
// The host page must provide <div id="hubSetup"></div> and a global
// requestData() that asks the plugin for its dropdown contents. In return it
// gets setOptions() for filling a <sdpi-select>.
(() => {
  const { streamDeckClient } = SDPIComponents;

  // sdpi-select's `dataSource` property is the NAME of an event the component
  // fetches for itself — assigning it an array leaves the select stuck empty.
  // These panels already hold the items, so write the <option> children it
  // falls back to; its mutation observer re-renders and re-applies `setting`.
  const UNGROUPED = "No Room";

  function toOption(item) {
    const option = document.createElement("option");
    option.value = item.value;
    option.text = item.label;
    option.disabled = Boolean(item.disabled);
    return option;
  }

  /** Rooms first, alphabetically, with the unassigned devices last — a device
   *  with no room should not sort into the R's. `order`, when given, replaces
   *  that with a fixed sequence: command groups read Common, More, Advanced
   *  Options, which is neither alphabetical nor stable across locales. */
  function toOptgroups(items, order) {
    const rooms = new Map();
    for (const item of items) {
      const room = item.group || UNGROUPED;
      if (!rooms.has(room)) rooms.set(room, []);
      rooms.get(room).push(toOption(item));
    }
    // Anything the caller did not name sorts after everything it did.
    const rank = (name) => {
      const at = order.indexOf(name);
      return at === -1 ? order.length : at;
    };
    return [...rooms.entries()]
      .sort(([a], [b]) => {
        if (order) return rank(a) - rank(b) || a.localeCompare(b);
        return a === UNGROUPED || b === UNGROUPED
          ? Number(a === UNGROUPED) - Number(b === UNGROUPED)
          : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
      })
      .map(([room, options]) => {
        const group = document.createElement("optgroup");
        group.label = room;
        group.append(...options);
        return group;
      });
  }

  window.setOptions = (id, options, placeholder, groupOrder) => {
    const el = document.getElementById(id);
    if (!el) {
      console.error(`setOptions: no element with id "${id}"`);
      return;
    }
    const items = options.length ? options : [{ value: "", label: placeholder, disabled: true }];

    // Every settings change re-requests the lists, and rebuilding an
    // unchanged select would close it under the user mid-click.
    const signature = JSON.stringify(items);
    if (el.dataset.options === signature) return;
    el.dataset.options = signature;

    // Rooms are optional in Hubitat and often unset on older hubs. Grouping
    // when nobody has one would file every device under a single "No Room"
    // heading, which is strictly worse than the flat list.
    const grouped = items.some((item) => item.group);
    el.replaceChildren(...(grouped ? toOptgroups(items, groupOrder) : items.map(toOption)));
  };

  document.getElementById("hubSetup").innerHTML = `
    <sdpi-item label="API URL">
      <sdpi-textfield setting="apiUrl" global
        placeholder="http://192.168.1.2/apps/api/229"></sdpi-textfield>
    </sdpi-item>
    <sdpi-item label="Access Token">
      <sdpi-password setting="accessToken" global
        placeholder="paste from the Maker API page"></sdpi-password>
    </sdpi-item>
    <sdpi-item label="Hub">
      <div style="display:flex;gap:8px;align-items:flex-start;width:100%">
        <div id="hubStatusText" style="font-size:9pt;line-height:1.4;flex:1">Connecting&hellip;</div>
        <button id="hubRefresh" type="button" title="Re-read devices and modes from the hub"
          style="flex:none;cursor:pointer">&#8635;</button>
      </div>
    </sdpi-item>`;

  const text = document.getElementById("hubStatusText");

  // The hub only re-reads its device list when the credentials change, so a
  // device added in Hubitat after setup never appears on its own.
  const refresh = document.getElementById("hubRefresh");
  refresh.addEventListener("click", () => {
    refresh.disabled = true;
    streamDeckClient.send("sendToPlugin", { event: "refresh" });
    // The reply is the ordinary options push; re-enable on a timer rather than
    // tracking it, so a hub that never answers does not leave a dead button.
    setTimeout(() => (refresh.disabled = false), 2000);
  });

  // Every failure state names the next thing to do — a colour alone does not
  // tell a first-time user whether the URL or the token is the problem.
  const MESSAGES = {
    unconfigured: [
      "#969696",
      "In Hubitat open <b>Apps &rarr; Maker API</b>. Paste its local URL above " +
        "(the whole sample URL is fine) and the Access Token below it.",
    ],
    connecting: ["#d8a13a", "Connecting to the hub&hellip;"],
    offline: [
      "#e04f4f",
      "Hub unreachable. Check the API URL and that this computer is on the " +
        "same network as the hub. Retrying automatically.",
    ],
    unauthorized: ["#e04f4f", "Access token rejected. Re-copy it from the Maker API page."],
  };

  function render(status, deviceCount) {
    if (status === "online") {
      text.style.color = "#3ba55d";
      text.innerHTML =
        deviceCount === undefined
          ? "Connected."
          : `Connected &mdash; ${deviceCount} device${deviceCount === 1 ? "" : "s"} available.`;
      return;
    }
    const [color, message] = MESSAGES[status] ?? MESSAGES.unconfigured;
    text.style.color = color;
    text.innerHTML = message;
  }

  // The key image itself, drawn by the plugin's own render path — the one
  // check that the whole configuration adds up to what the user wanted.
  // Appended rather than templated in so it lands after the action's own
  // fields in all three panels, and only has to be written once.
  let preview;
  let clearIcon;
  // The first options push can beat DOMContentLoaded; hold it rather than drop it.
  let lastPreview = "";
  let hasCustomIcon = false;

  window.addEventListener("DOMContentLoaded", () => {
    const item = document.createElement("sdpi-item");
    item.setAttribute("label", "Preview");
    item.innerHTML = `
      <div style="display:flex;gap:8px;align-items:center">
        <img id="keyPreview" width="72" height="72"
          style="border-radius:9px;background:#1d1d1d" alt="Key preview" />
        <button id="clearIcon" type="button" style="cursor:pointer">Clear icon</button>
      </div>`;
    document.body.append(item);

    preview = document.getElementById("keyPreview");
    if (lastPreview) preview.src = lastPreview;

    // sdpi-file can pick a new icon but never un-pick one, which leaves
    // deleting the whole action as the only way back to the default.
    clearIcon = document.getElementById("clearIcon");
    clearIcon.hidden = !hasCustomIcon;
    clearIcon.addEventListener("click", () =>
      // The plugin has to be the one to write it: a panel never sees its own
      // setSettings, so sdpi-file would go on showing the discarded file.
      streamDeckClient.send("sendToPlugin", { event: "clearIcon" }),
    );
  });

  streamDeckClient.sendToPropertyInspector.subscribe(({ payload }) => {
    // The plugin fires this when the connection resolves; the panel's own
    // request raced ahead of it and came back empty.
    if (payload?.event === "hubStatus") {
      requestData();
      return;
    }
    if (payload?.preview) {
      lastPreview = payload.preview;
      if (preview) preview.src = lastPreview;
    }
    if (payload?.settings) {
      hasCustomIcon = Boolean(payload.settings.customIcon);
      if (clearIcon) clearIcon.hidden = !hasCustomIcon;
    }
    if (payload?.status) render(payload.status, payload.devices?.length);
  });

  render("connecting");
})();
