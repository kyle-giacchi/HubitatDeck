import type { Device } from "./types";

/** Every command the hub reports for this device, plus the synthetic toggle
 *  where it means something. Also the trust boundary `hub.send` checks
 *  against — deliberately as wide as the hub itself, no wider. See
 *  docs/adr/0002: a staleness guard, never a safety gate. */
export function commandsFor(device: Device): string[] {
  // Some drivers report a real "toggle" of their own; the synthetic one must
  // not double it up in the select.
  const reported = device.commands;
  return [...new Set(toggleCommand(device) ? ["toggle", ...reported] : reported)];
}

export function toggleCommand(device: Device): string | undefined {
  if (device.capabilities.includes("Switch")) {
    return device.attributes.switch === "on" ? "off" : "on";
  }
  if (device.capabilities.includes("Lock")) {
    return device.attributes.lock === "locked" ? "unlock" : "lock";
  }
  // A pure button (no Switch, no Lock — a Sonoff-style controller) has no
  // on/off state to flip, but the default tapBehavior is still "toggle": a
  // freshly-added key must do something on tap, not just alert.
  if (device.capabilities.includes("PushableButton") && device.commands.includes("push")) {
    return "push";
  }
  return undefined;
}
