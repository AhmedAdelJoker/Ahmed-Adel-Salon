/**
 * fetchAllAppointments paging contract: the board needs the whole range,
 * so fetch follows X-Total-Count instead of one capped request that
 * silently truncated wider ranges at 1000 rows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn() },
}));

import api from "@/services/api";
import { fetchAllAppointments } from "@/hooks/useAppointments";

const getMock = vi.mocked(api.get);

beforeEach(() => {
  getMock.mockReset();
});

describe("fetchAllAppointments", () => {
  it("pages until the reported total is collected", async () => {
    getMock
      .mockResolvedValueOnce({
        data: [{ id: 1 }, { id: 2 }],
        headers: { "x-total-count": "3" },
      } as never)
      .mockResolvedValueOnce({
        data: [{ id: 3 }],
        headers: { "x-total-count": "3" },
      } as never);

    const rows = await fetchAllAppointments({
      dateFilter: "custom",
      startDate: "2030-03-01",
      endDate: "2030-03-31",
    });

    expect(rows).toHaveLength(3);
    expect(getMock).toHaveBeenCalledTimes(2);
    const firstParams = (
      getMock.mock.calls[0][1] as { params: Record<string, unknown> }
    ).params;
    expect(firstParams.start_date).toBe("2030-03-01");
    expect(firstParams.end_date).toBe("2030-03-31");
    const secondParams = (
      getMock.mock.calls[1][1] as { params: Record<string, unknown> }
    ).params;
    expect(secondParams.skip).toBe(2);
  });

  it("stops after one page when the total header is absent", async () => {
    getMock.mockResolvedValueOnce({
      data: [{ id: 1 }],
      headers: {},
    } as never);

    const rows = await fetchAllAppointments({});

    expect(rows).toHaveLength(1);
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it("stops on an empty page even if the total claims more", async () => {
    getMock.mockResolvedValueOnce({
      data: [],
      headers: { "x-total-count": "5" },
    } as never);

    const rows = await fetchAllAppointments({ dateFilter: "today" });

    expect(rows).toHaveLength(0);
    expect(getMock).toHaveBeenCalledTimes(1);
  });
});
