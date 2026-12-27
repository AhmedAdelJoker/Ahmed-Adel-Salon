import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { useApprovalRetry } from "@/features/pos/hooks/useApprovalRetry";
import { useCheckoutSounds } from "@/features/pos/hooks/useCheckoutSounds";

describe("useApprovalRetry (POS-12)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps one listener per mount and always calls the latest handler", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const first = vi.fn();
    const second = vi.fn();

    const { rerender, unmount } = renderHook(
      ({ onSaved }) => useApprovalRetry(onSaved),
      { initialProps: { onSaved: first } },
    );

    const added = () =>
      addSpy.mock.calls.filter(([type]) => type === "pos:approval-saved");
    expect(added()).toHaveLength(1);

    // A re-render must not churn the subscription.
    rerender({ onSaved: second });
    rerender({ onSaved: second });
    expect(added()).toHaveLength(1);

    // The ref makes the newest render's handler the one that runs.
    window.dispatchEvent(new Event("pos:approval-saved"));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    unmount();
    expect(
      removeSpy.mock.calls.filter(([type]) => type === "pos:approval-saved"),
    ).toHaveLength(1);
  });
});

describe("useCheckoutSounds (POS-12)", () => {
  const oscStart = vi.fn();
  let closeMock: ReturnType<typeof vi.fn>;

  class FakeAudioNode {
    frequency = {
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
    gain = {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
    type = "sine";
    connect = (node: unknown) => node;
    start = oscStart;
    stop = vi.fn();
  }

  class FakeAudioContext {
    currentTime = 0;
    destination = {};
    createOscillator = () => new FakeAudioNode();
    createGain = () => new FakeAudioNode();
    close = closeMock;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    closeMock = vi.fn().mockResolvedValue(undefined);
    vi.useFakeTimers();
    Object.defineProperty(window, "AudioContext", {
      value: FakeAudioContext,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  });

  it("plays one arpeggio for success and one tone for failure", () => {
    const { result } = renderHook(() => useCheckoutSounds());

    result.current.playSuccessSound();
    expect(oscStart).toHaveBeenCalledTimes(3);

    oscStart.mockClear();
    result.current.playErrorSound();
    expect(oscStart).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(800);
    expect(closeMock).toHaveBeenCalledTimes(2);
  });

  it("never throws when the browser has no audio", () => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    const { result } = renderHook(() => useCheckoutSounds());

    expect(() => result.current.playSuccessSound()).not.toThrow();
    expect(() => result.current.playErrorSound()).not.toThrow();
  });
});
