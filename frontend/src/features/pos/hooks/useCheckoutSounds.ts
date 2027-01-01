import { useCallback, useMemo } from "react";

/**
 * Checkout feedback tones, synthesized locally with WebAudio.
 *
 * No external asset: the sounds must work offline and cannot depend on a CDN
 * being reachable. One implementation for both tones (the previous code had
 * two near-identical oscillator blocks copy-pasted in CheckoutBar) and a
 * no-op when audio is unavailable -- sound is a nicety, the sale must proceed.
 */
type CheckoutSound = "success" | "error";

function playTone(kind: CheckoutSound): void {
  let ctx: AudioContext;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    ctx = new AudioCtx();
  } catch {
    return;
  }

  if (kind === "success") {
    const notes = [523.25, 659.25, 783.99]; // C5-E5-G5 "done" arpeggio
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.09;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  } else {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(220, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(140, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  }

  // Contexts are not reused -- close this one once the tone finishes.
  setTimeout(() => void ctx.close().catch(() => {}), 800);
}

export function useCheckoutSounds(): {
  playSuccessSound: () => void;
  playErrorSound: () => void;
} {
  const playSuccessSound = useCallback(() => playTone("success"), []);
  const playErrorSound = useCallback(() => playTone("error"), []);
  return useMemo(
    () => ({ playSuccessSound, playErrorSound }),
    [playSuccessSound, playErrorSound],
  );
}
