const DEFAULT_LONG_PRESS_MS = 500;

/**
 * Tap versus long-press, with no latency on the tap path.
 *
 * The original plugin nested two promises around single-shot setIntervals to
 * also detect double-clicks, which cost every press a 200ms delay. Tap plus
 * long-press covers the same ground without that.
 */
export function createPressTimer(opts: {
  longPressMs?: number;
  onTap: () => void;
  onLongPress: () => void;
}): { down(): void; up(): void; cancel(): void } {
  const threshold = opts.longPressMs ?? DEFAULT_LONG_PRESS_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pressed = false;
  let longPressFired = false;

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  return {
    down() {
      pressed = true;
      longPressFired = false;
      clear();
      timer = setTimeout(() => {
        longPressFired = true;
        timer = undefined;
        opts.onLongPress();
      }, threshold);
    },
    up() {
      clear();
      if (!pressed) return;
      pressed = false;
      if (!longPressFired) opts.onTap();
    },
    cancel() {
      clear();
      pressed = false;
      longPressFired = false;
    },
  };
}
