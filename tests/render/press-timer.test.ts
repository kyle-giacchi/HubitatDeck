import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPressTimer } from "../../src/render/press-timer";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("fires onTap immediately on release, with no delay", () => {
  const onTap = vi.fn();
  const onLongPress = vi.fn();
  const timer = createPressTimer({ onTap, onLongPress });

  timer.down();
  timer.up();

  // The original delayed every press by 200ms to watch for a double-click.
  expect(onTap).toHaveBeenCalledTimes(1);
  expect(onLongPress).not.toHaveBeenCalled();
});

it("fires onLongPress once the threshold elapses, before release", () => {
  const onTap = vi.fn();
  const onLongPress = vi.fn();
  const timer = createPressTimer({ longPressMs: 500, onTap, onLongPress });

  timer.down();
  vi.advanceTimersByTime(500);

  expect(onLongPress).toHaveBeenCalledTimes(1);

  timer.up();
  expect(onTap).not.toHaveBeenCalled();
});

it("does not fire onTap twice when up arrives without down", () => {
  const onTap = vi.fn();
  const timer = createPressTimer({ onTap, onLongPress: vi.fn() });
  timer.up();
  expect(onTap).not.toHaveBeenCalled();
});

it("cancel() suppresses both callbacks", () => {
  const onTap = vi.fn();
  const onLongPress = vi.fn();
  const timer = createPressTimer({ longPressMs: 500, onTap, onLongPress });

  timer.down();
  timer.cancel();
  vi.advanceTimersByTime(1_000);
  timer.up();

  expect(onTap).not.toHaveBeenCalled();
  expect(onLongPress).not.toHaveBeenCalled();
});
