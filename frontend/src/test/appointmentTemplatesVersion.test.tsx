import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("@/services/api", () => ({
  default: { put: vi.fn() },
}));

import api from "@/services/api";
import { useReplaceAppointmentTemplates } from "@/hooks/useAppointments";

const putMock = vi.mocked(api.put);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);

const ITEMS = [{ id: "t1", name: "قص + ذقن", service_ids: [1, 2] }];

describe("appointment templates optimistic locking", () => {
  it("sends the version read with the list", async () => {
    putMock.mockResolvedValue({ data: { items: ITEMS, version: "next" } } as never);
    const { result } = renderHook(() => useReplaceAppointmentTemplates(), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync({ items: ITEMS, version: "abc123" });
    });

    expect(putMock).toHaveBeenCalledWith("/appointments/templates", {
      items: ITEMS,
      version: "abc123",
    });
  });

  it("omits version when the server did not send one", async () => {
    putMock.mockResolvedValue({ data: { items: ITEMS } } as never);
    const { result } = renderHook(() => useReplaceAppointmentTemplates(), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync({ items: ITEMS, version: undefined });
    });

    expect(putMock).toHaveBeenCalledWith("/appointments/templates", {
      items: ITEMS,
    });
  });
});
