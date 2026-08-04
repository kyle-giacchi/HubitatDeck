// Shared first-run block for all three property inspectors: the global
// credential fields, a live connection status line, and the re-request that
// fires when the hub finishes connecting. Injected rather than copied so the
// three panels cannot drift apart.
//
// The host page must provide <div id="hubSetup"></div> and a global
// requestData() that asks the plugin for its dropdown contents.
(() => {
  const { streamDeckClient } = SDPIComponents;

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
      <div id="hubStatusText" style="font-size:9pt;line-height:1.4">Connecting&hellip;</div>
    </sdpi-item>`;

  const text = document.getElementById("hubStatusText");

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

  streamDeckClient.sendToPropertyInspector.subscribe(({ payload }) => {
    // The plugin fires this when the connection resolves; the panel's own
    // request raced ahead of it and came back empty.
    if (payload?.event === "hubStatus") {
      requestData();
      return;
    }
    if (payload?.status) render(payload.status, payload.devices?.length);
  });

  render("connecting");
})();
