import { describe, it, expect } from "vitest";
import { camelToSnakeKey, normalizeKeysToSnake } from "@/lib/api/caseNormalize";
import { normalizeListResponse } from "@/services/apiAdapter";

/**
 * The payroll endpoints serialize through Pydantic aliases (`totalNetSalary`,
 * `employeeNameSnapshot`) while every other endpoint in the product returns
 * raw snake_case models. The old table read `employee_name_snapshot`, received
 * `undefined` and rendered an empty sheet with a perfectly healthy API behind
 * it. This guard pins the normalization at the service boundary so a schema
 * change on the backend cannot silently blank the page again.
 */
describe("payroll API key normalization", () => {
  it("converts camel keys and leaves snake keys untouched", () => {
    expect(camelToSnakeKey("totalNetSalary")).toBe("total_net_salary");
    expect(camelToSnakeKey("employeeId")).toBe("employee_id");
    expect(camelToSnakeKey("net_salary")).toBe("net_salary");
    expect(camelToSnakeKey("id")).toBe("id");
  });

  it("normalizes a summary payload into the shape the hooks read", () => {
    const api = normalizeKeysToSnake({
      month: 11,
      year: 2026,
      totalNetSalary: "12345.60",
      paidTotal: "5000",
      unpaidTotal: "7345.60",
      employeesCount: 2,
      paidCount: 1,
      cancelledCount: 0,
      averageNetSalary: "6172.80",
    });

    expect(api).toMatchObject({
      total_net_salary: "12345.60",
      paid_total: "5000",
      unpaid_total: "7345.60",
      employees_count: 2,
      paid_count: 1,
      cancelled_count: 0,
      average_net_salary: "6172.80",
    });
    expect(api).not.toHaveProperty("totalNetSalary");
  });

  it("normalizes nested payroll rows, insights and advances recursively", () => {
    const payload = normalizeKeysToSnake({
      items: [
        {
          id: 1,
          employeeId: 7,
          employeeNameSnapshot: "Nour Hassan",
          netSalary: "2200.00",
          paymentMethod: "card",
          paymentDate: "2026-11-18T10:00:00",
        },
      ],
      total: 1,
      topEarners: [{ employeeId: 7, name: "Nour Hassan", netSalary: "2200.00" }],
      statusMix: [{ status: "paid", count: 1, amount: "2200.00" }],
      composition: { base: "2000", gross: "2400", net: "2200" },
      pendingAdvancesCount: 2,
      advanceAging: [{ bucket: "0-30", count: 2, amount: "150.00" }],
    }) as unknown as {
      items: Record<string, unknown>[];
      top_earners: Record<string, unknown>[];
      status_mix: Record<string, unknown>[];
      composition: Record<string, unknown>;
      advance_aging: Record<string, unknown>[];
      pending_advances_count?: number;
    };

    expect(payload.items[0]).toMatchObject({
      employee_id: 7,
      employee_name_snapshot: "Nour Hassan",
      net_salary: "2200.00",
      payment_method: "card",
      payment_date: "2026-11-18T10:00:00",
    });
    expect(payload.top_earners[0]).toMatchObject({ employee_id: 7, net_salary: "2200.00" });
    expect(payload.status_mix[0]).toMatchObject({ count: 1, amount: "2200.00" });
    expect(payload.advance_aging[0]).toMatchObject({ bucket: "0-30", count: 2 });
    expect(payload.pending_advances_count).toBe(2);
  });

  it("does not overwrite an explicit snake_case key with its alias", () => {
    const normalized = normalizeKeysToSnake({
      net_salary: "100",
      netSalary: "999",
    });
    expect(normalized.net_salary).toBe("100");
  });

  it("keeps X-Total-Count from the list adapter after normalization", () => {
    const response = {
      data: [{ employeeNameSnapshot: "Ahmed", netSalary: "700" }],
      headers: { "x-total-count": "42" },
    };
    const list = normalizeKeysToSnake(normalizeListResponse(response));
    expect(list.total).toBe(42);
    expect(list.items[0]).toMatchObject({
      employee_name_snapshot: "Ahmed",
      net_salary: "700",
    });
  });
});
