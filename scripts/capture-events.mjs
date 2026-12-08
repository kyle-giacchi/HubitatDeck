// Record raw frames from a real hub's event socket into tests/fixtures/eventsocket/,
// so parsing is tested against what Hubitat actually sends, not what we expect.
//
//   node scripts/capture-events.mjs <hub-ip> [seconds=120]
//
// While it runs, change the hub's mode and arm/disarm HSM: those LOCATION events
// are what the fixtures exist for. The socket needs no token. Review the file
// before committing: frames carry your device names.
import { mkdirSync, writeFileSync } from "node:fs";

const [host, seconds = "120"] = process.argv.slice(2);
if (!host) {
  console.error("usage: node scripts/capture-events.mjs <hub-ip> [seconds]");
  process.exit(1);
}

const frames = [];
const ws = new WebSocket(`ws://${host}/eventsocket`);
ws.onopen = () => console.log(`connected to ${host}, recording for ${seconds}s`);
ws.onerror = () => {
  console.error(`could not connect to ws://${host}/eventsocket`);
  process.exit(1);
};
ws.onmessage = (message) => {
  const frame = String(message.data);
  frames.push(frame);
  console.log(frame);
};

setTimeout(() => {
  ws.close();
  const dir = "tests/fixtures/eventsocket";
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/captured-${new Date().toISOString().slice(0, 10)}.jsonl`;
  writeFileSync(file, frames.map((f) => f.replace(/\s*\n\s*/g, " ")).join("\n") + "\n");
  console.log(`${frames.length} frames -> ${file}`);
  process.exit(0);
}, Number(seconds) * 1000);
