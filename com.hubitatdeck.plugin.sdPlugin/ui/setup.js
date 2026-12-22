// Shared first-run block for all three property inspectors: the global
// credential fields, a live connection status line, and the re-request that
// fires when the hub finishes connecting. Injected rather than copied so the
// three panels cannot drift apart.
//
// The host page must provide <div id="hubSetup"></div> and a global
// requestData() that asks the plugin for its dropdown contents. In return it
// gets setOptions() for filling a <sdpi-select>, hubOnline() for wording an
// empty one, and a search box above any select with id "deviceId".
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

  // The Icon picker is the same select in all three panels, filled from the
  // plugin's glyph table plus the two fixed entries a glyph table doesn't have.
  window.setGlyphOptions = (id, glyphs, automaticLabel) => {
    // "No Icon", not "None": in a picker whose other entries are all pictures,
    // "None" reads as "no *choice* made" — the automatic entry's job — rather
    // than as the deliberate choice of a key that is a number and nothing else.
    setOptions(id, [{ value: "", label: automaticLabel }, { value: "none", label: "No Icon" }, ...(glyphs ?? [])]);
  };

  // The Color Method select's default option means two different things
  // depending on whether the selected device has any on/off signal (see
  // keyControls in style.ts) — the plugin decides which and pushes it with
  // every "devices" event, since only it knows the device's
  // attributes/capabilities.
  window.setAccentDefaultLabel = (byValue) => {
    const option = document.getElementById("accentDefaultOption");
    if (option) option.textContent = byValue === false ? "Global Settings" : "Global Settings (By value)";
  };

  window.setOptions = (id, options, placeholder, groupOrder) => {
    const el = document.getElementById(id);
    if (!el) {
      console.error(`setOptions: no element with id "${id}"`);
      return;
    }
    const items = options.length ? options : [{ value: "", label: placeholder, disabled: true }];

    if (id === "deviceId") deviceList = [el, items, groupOrder];
    fill(el, items, groupOrder);
  };

  // Device search. A plain input, so typing is never written to settings.
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Filter by name or room";
  search.setAttribute("aria-label", "Filter devices");
  search.style.cssText =
    "width:100%;box-sizing:border-box;height:30px;padding:0 8px;border:0;" +
    "background:#3d3d3d;color:#d8d8d8;color-scheme:dark;font:9pt 'Segoe UI',Arial,Roboto,Helvetica,sans-serif";
  let deviceList;
  search.addEventListener("input", () => deviceList && fill(...deviceList));

  function fill(el, items, groupOrder) {
    // Rooms are optional in Hubitat and often unset on older hubs. Grouping
    // when nobody has one would file every device under a single "No Room"
    // heading, which is strictly worse than the flat list.
    const grouped = items.some((item) => item.group);
    let shown = items;
    let noMatch = false;
    const query = el.id === "deviceId" ? search.value.trim().toLowerCase() : "";
    if (query && !items[0].disabled) {
      const matches = (item) => [item.label, item.group].some((t) => t?.toLowerCase().includes(query));
      noMatch = !items.some(matches);
      // The selected device stays, or filtering would blank the saved choice.
      shown = items.filter((item) => matches(item) || item.value === el.value);
    }

    // Every settings change re-requests the lists, and rebuilding an
    // unchanged select would close it under the user mid-click.
    const signature = JSON.stringify([grouped, noMatch, shown]);
    if (el.dataset.options === signature) return;
    el.dataset.options = signature;

    const children = grouped ? toOptgroups(shown, groupOrder) : shown.map(toOption);
    if (noMatch) children.push(toOption({ value: "", label: "No matches", disabled: true }));
    el.replaceChildren(...children);
  }

  // The credentials are global — set once, then in the way on every key's
  // panel forever. <details> keeps them one click from reach without letting
  // them outrank the setting the user actually opened this panel to change.
  // The .grp rule is here too so the three panels share one splitter style.
  document.getElementById("hubSetup").innerHTML = `
    <style>
      .grp {
        margin: 14px 0 6px; padding-top: 8px; border-top: 1px solid #3d3d3d;
        font-size: 8pt; text-transform: uppercase; letter-spacing: 0.08em; color: #969696;
        font-family: "Segoe UI", Arial, Roboto, Helvetica, sans-serif;
      }
      details > summary {
        cursor: pointer; user-select: none; padding: 2px 0 6px;
        font-size: 9pt; font-family: "Segoe UI", Arial, Roboto, Helvetica, sans-serif;
      }
    </style>
    <details id="hubDetails" open>
      <summary id="hubSummary">Hub &mdash; connecting&hellip;</summary>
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
      </sdpi-item>
    </details>
    <details id="appearanceDetails">
      <summary style="color:#3ba55d">Global Configuration</summary>
      <sdpi-item label="Default On Accent Color">
        <sdpi-color setting="defaultOnStateAccentColor" global default="#3ddc84"></sdpi-color>
      </sdpi-item>
      <sdpi-item label="Temperature Units">
        <sdpi-select setting="temperatureUnit" global default="">
          <option value="">Automatic (what the hub reports)</option>
          <option value="F">Fahrenheit</option>
          <option value="C">Celsius</option>
        </sdpi-select>
      </sdpi-item>
      <div id="ladderRows"></div>
      <sdpi-item label="Thresholds">
        <select id="ladderAdd" style="width:100%"></select>
      </sdpi-item>
    </details>`;

  const text = document.getElementById("hubStatusText");
  const details = document.getElementById("hubDetails");
  const summary = document.getElementById("hubSummary");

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

  // --- Threshold Ladder tuning ---
  //
  // Only the stages' cutoffs and colours are the user's: how many stages an
  // attribute has, which way each one faces and which glyph it carries are
  // ours, so a tuned ladder can never end up with a full-battery glyph on its
  // low stage. Stored under one global `thresholds` key, indexed by the stage's
  // place in the built-in ladder — see setThresholdTuning in style.ts.
  //
  // Hand-built rather than sdpi-bound: sdpi's `setting` writes one flat named
  // key, and this is a nested object whose rows are not known until the plugin
  // says which attributes have ladders.
  const ladderRows = document.getElementById("ladderRows");
  const ladderAdd = document.getElementById("ladderAdd");
  let ladders = [];
  let globals = {};

  const ladderFor = (attribute) => ladders.find((l) => l.attribute === attribute);
  const titled = (attribute) => attribute.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

  async function saveTuning(tuning) {
    globals = { ...globals, thresholds: tuning };
    // Both writers save the whole object, and a panel never hears its own
    // writes. Read first so sdpi's credentials survive this one, and again
    // after so sdpi's copy has the tuning before its next write. The reply
    // also redraws the rows.
    const fresh = await streamDeckClient.getGlobalSettings();
    await streamDeckClient.setGlobalSettings({ ...fresh, thresholds: tuning });
    await streamDeckClient.getGlobalSettings();
  }

  function renderLadders() {
    const tuning = globals.thresholds ?? {};
    ladderRows.replaceChildren();

    // Only attributes the user has taken over: an untouched ladder is working
    // as intended and does not need a row arguing otherwise.
    for (const attribute of Object.keys(tuning)) {
      const ladder = ladderFor(attribute);
      if (!ladder) continue;

      const heading = document.createElement("sdpi-item");
      heading.setAttribute("label", titled(attribute));
      const reset = document.createElement("button");
      reset.type = "button";
      reset.textContent = "Use defaults";
      reset.style.cssText = "cursor:pointer";
      reset.addEventListener("click", () => {
        const { [attribute]: _dropped, ...rest } = tuning;
        saveTuning(rest);
      });
      heading.append(reset);
      ladderRows.append(heading);

      for (const stage of ladder.stages) {
        const saved = tuning[attribute]?.[stage.index] ?? {};
        const row = document.createElement("sdpi-item");
        row.setAttribute("label", stage.direction === "below" ? "Under" : "Over");

        const at = document.createElement("input");
        at.type = "number";
        at.value = saved.at ?? stage.at;
        at.style.cssText = "width:4.5em";
        const color = document.createElement("input");
        color.type = "color";
        color.value = saved.color ?? stage.color;
        color.style.cssText = "flex:none;cursor:pointer";
        const unit = document.createElement("span");
        unit.textContent = ladder.unit;
        unit.style.cssText = "font-size:9pt;color:#969696";

        const write = () => {
          const stages = [...(tuning[attribute] ?? [])];
          // Number("") is 0: an emptied box means our default, not a cutoff of 0.
          stages[stage.index] = { at: at.value === "" ? stage.at : Number(at.value), color: color.value };
          saveTuning({ ...tuning, [attribute]: stages });
        };
        at.addEventListener("change", write);
        color.addEventListener("change", write);

        const cell = document.createElement("div");
        cell.style.cssText = "display:flex;gap:8px;align-items:center;width:100%";
        cell.append(at, unit, color);
        row.append(cell);
        ladderRows.append(row);
      }
    }

    const available = ladders.filter((l) => !(l.attribute in tuning));
    ladderAdd.replaceChildren(
      ...[{ value: "", label: available.length ? "Add an attribute…" : "All customised" }, ...available.map((l) => ({ value: l.attribute, label: titled(l.attribute) }))].map(toOption),
    );
    ladderAdd.disabled = available.length === 0;
  }

  // Seeded with our own defaults rather than left empty, so the rows that
  // appear are the ladder the key is drawing right now.
  ladderAdd.addEventListener("change", () => {
    const ladder = ladderFor(ladderAdd.value);
    if (!ladder) return;
    const stages = [];
    for (const stage of ladder.stages) stages[stage.index] = { at: stage.at, color: stage.color };
    saveTuning({ ...(globals.thresholds ?? {}), [ladder.attribute]: stages });
  });

  streamDeckClient.didReceiveGlobalSettings.subscribe(({ payload }) => {
    globals = payload?.settings ?? {};
    renderLadders();
  });
  streamDeckClient.getGlobalSettings();

  // Every failure state names the next thing to do — a colour alone does not
  // tell a first-time user whether the URL or the token is the problem. The
  // short form is all the collapsed summary has room for; the long one is
  // what the user sees once it is open, which is exactly when it is wrong.
  const MESSAGES = {
    unconfigured: [
      "#969696",
      "not set up",
      "In Hubitat open <b>Apps &rarr; Maker API</b>. Paste its local URL above " +
        "(the whole sample URL is fine) and the Access Token below it.",
    ],
    connecting: ["#d8a13a", "connecting&hellip;", "Connecting to the hub&hellip;"],
    offline: [
      "#e04f4f",
      "unreachable",
      "Hub unreachable. Check the API URL and that this computer is on the " +
        "same network as the hub. Retrying automatically.",
    ],
    unauthorized: [
      "#e04f4f",
      "token rejected",
      "Access token rejected. Re-copy it from the Maker API page.",
    ],
  };

  let lastStatus;
  window.hubOnline = () => lastStatus === "online";

  function render(status, deviceCount, cloud) {
    const online = status === "online";
    const devices =
      deviceCount === undefined ? "" : `${deviceCount} device${deviceCount === 1 ? "" : "s"}`;
    const [color, brief, detail] = online
      ? [
          "#3ba55d",
          (devices ? `connected, ${devices}` : "connected") + (cloud ? `, every ${cloud} s` : ""),
          (devices ? `Connected &mdash; ${devices} available.` : "Connected.") +
            (cloud ? ` Cloud URL: updates every ${cloud} s.` : ""),
        ]
      : (MESSAGES[status] ?? MESSAGES.unconfigured);

    text.style.color = color;
    text.innerHTML = detail;
    summary.style.color = color;
    summary.innerHTML = `Hub &mdash; ${brief}`;

    // Only on a change: re-collapsing on every push would shut the panel
    // under a user who opened it to re-paste a token on a working hub.
    if (status !== lastStatus) details.open = !online;
    lastStatus = status;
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
    const deviceRow = document.getElementById("deviceId")?.closest("sdpi-item");
    if (deviceRow) {
      const row = document.createElement("sdpi-item");
      row.setAttribute("label", "Search");
      row.append(search);
      deviceRow.before(row);
    }

    const item = document.createElement("sdpi-item");
    item.setAttribute("label", "Preview");
    item.innerHTML = `
      <img id="keyPreview" width="72" height="72"
        style="border-radius:9px;background:#1d1d1d" alt="Key preview" />`;
    document.body.append(item);

    preview = document.getElementById("keyPreview");
    if (lastPreview) preview.src = lastPreview;

    // sdpi-file can pick a new icon but never un-pick one, which leaves
    // deleting the whole action as the only way back to the default. It
    // belongs in the Custom Icon row, next to the field it clears — sdpi-item
    // is a two-column grid, so the two need a flex wrapper to share the cell.
    const file = document.querySelector("sdpi-file");
    clearIcon = document.createElement("button");
    clearIcon.type = "button";
    clearIcon.textContent = "Clear";
    clearIcon.style.cssText = "flex:none;cursor:pointer";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;align-items:center;width:100%";
    file.replaceWith(row);
    row.append(file, clearIcon);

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
    // The ladder table is the plugin's, and it rides on every options push —
    // it can therefore arrive either side of the global settings this section
    // lays over it, so both paths re-render.
    if (payload?.ladders) {
      ladders = payload.ladders;
      renderLadders();
    }
    if (payload?.preview) {
      lastPreview = payload.preview;
      if (preview) preview.src = lastPreview;
    }
    if (payload?.settings) {
      hasCustomIcon = Boolean(payload.settings.customIcon);
      if (clearIcon) clearIcon.hidden = !hasCustomIcon;
    }
    if (payload?.status) {
      render(payload.status, payload.deviceCount, payload.cloud);
    }
  });

  render("connecting");
})();
