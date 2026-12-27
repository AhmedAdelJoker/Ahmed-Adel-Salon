/**
 * The board's realtime invalidation must cover walk-in events too.
 *
 * The backend publishes walk-in tickets as `walkin_updated`, but the hook
 * only matched the `appointment_` prefix, so the queue stayed stale until the
 * next poll.
 */

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const listeners: Array<(event: MessageEvent) => void> = [];
  const socket = {
    addEventListener: (_type: string, cb: (event: MessageEvent) => void) => {
      listeners.push(cb);
    },
    removeEventListener: (_type: string, cb: (event: MessageEvent) => void) => {
      const index = listeners.indexOf(cb);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  return { listeners, socket };
});

vi.mock("@/context/SocketContext", () => ({
  useSocket: () => ({ socket: hoisted.socket, connected: true }),
}));

vi.mock("@/features/reception/api", () => ({
  fetchReceptionBoard: vi.fn().mockResolvedValue({ appointments: [], queue: [] }),
}));

import { useReceptionBoardData } from "@/features/reception/hooks/useReceptionBoardData";

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, Wrapper };
}

function emit(event: string) {
  for (const listener of [...hoisted.listeners]) {
    listener(new MessageEvent("message", { data: JSON.stringify({ event }) }));
  }
}

beforeEach(() => {
  hoisted.listeners.length = 0;
});

describe("useReceptionBoardData realtime", () => {
  it("invalidates the board on walk-in events", async () => {
    const { client, Wrapper } = makeWrapper();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useReceptionBoardData("2026-12-16"), { wrapper: Wrapper });

    await waitFor(() => expect(hoisted.listeners.length).toBeGreaterThan(0));
    invalidate.mockClear();

    emit("walkin_updated");

    expect(invalidate).toHaveBeenCalled();
  });

  it("still invalidates on appointment events and ignores others", async () => {
    const { client, Wrapper } = makeWrapper();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useReceptionBoardData("2026-12-16"), { wrapper: Wrapper });

    await waitFor(() => expect(hoisted.listeners.length).toBeGreaterThan(0));
    invalidate.mockClear();

    emit("something_else");
    expect(invalidate).not.toHaveBeenCalled();

    emit("appointment_status_changed");
    expect(invalidate).toHaveBeenCalled();
  });
});
