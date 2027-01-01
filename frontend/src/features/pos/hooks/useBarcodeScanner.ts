import { useEffect, useRef } from "react";

import { isScanBurst } from "@/features/pos/domain/barcode";

/**
 * Detects hardware barcode-scanner input (fast keystrokes ending in Enter)
 * anywhere on the till, including when focus sits in the catalogue search
 * (the usual scanner target). Slow human typing never triggers it: every
 * gap over 150ms resets the buffer, and the burst must average <80ms per
 * keystroke — see `isScanBurst`.
 */
export function useBarcodeScanner(
  onScan: (code: string) => void,
  enabled = true,
) {
  const callbackRef = useRef(onScan);
  callbackRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = "";
    let intervals: number[] = [];
    let lastAt = 0;

    const reset = () => {
      buffer = "";
      intervals = [];
      lastAt = 0;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        reset();
        return;
      }
      const now = performance.now();

      if (event.key === "Enter") {
        const code = buffer.trim();
        const burst = isScanBurst(intervals);
        reset();
        if (burst && code.length >= 3) {
          event.preventDefault();
          callbackRef.current(code);
        }
        return;
      }

      if (event.key.length !== 1) return;

      if (lastAt && now - lastAt > 150) {
        buffer = "";
        intervals = [];
      }
      if (lastAt && buffer) intervals.push(now - lastAt);
      buffer += event.key;
      lastAt = now;
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      reset();
    };
  }, [enabled]);
}
