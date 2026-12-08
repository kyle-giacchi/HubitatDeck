// Build, then make Stream Deck actually run the new bundle. `streamdeck restart`
// can report success while the old plugin host keeps running, so this kills the
// host by process instead and waits for the respawn to write to the live log.
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

const LOG = "com.hubitatdeck.plugin.sdPlugin/logs/com.hubitatdeck.plugin.0.log";
const MATCH = "com.hubitatdeck.plugin.sdPlugin";
const WAIT_MS = 20_000;

execSync("npm run build", { stdio: "inherit" });

const killedAt = Date.now();
if (process.platform === "win32") {
  const ps = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${MATCH}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }`;
  const pids = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim();
  console.log(pids ? `killed plugin host: ${pids.split(/\s+/).join(", ")}` : "no plugin host running");
} else {
  try {
    execFileSync("pkill", ["-f", MATCH]);
    console.log("killed plugin host");
  } catch {
    console.log("no plugin host running");
  }
}

const deadline = killedAt + WAIT_MS;
while (Date.now() < deadline) {
  if (existsSync(LOG) && statSync(LOG).mtimeMs > killedAt) {
    console.log(`--- ${LOG} (tail)`);
    console.log(readFileSync(LOG, "utf8").trimEnd().split("\n").slice(-15).join("\n"));
    process.exit(0);
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.error(`No new log line within ${WAIT_MS / 1000}s. Is Stream Deck running?`);
process.exit(1);
