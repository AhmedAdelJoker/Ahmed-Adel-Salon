import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useBulkSelection } from "@/features/hr/hooks/useBulkSelection";
import type { EmployeeRecord } from "@/types/employee";

const emp = (id: number) =>
  ({ id, fullName: `Emp ${id}` }) as unknown as EmployeeRecord;

describe("useBulkSelection", () => {
  it("toggles one employee on and off", () => {
    const { result } = renderHook(() => useBulkSelection());
    act(() => result.current.toggleOne(emp(1)));
    expect(result.current.isSelected(1)).toBe(true);
    expect(result.current.selectedList).toHaveLength(1);

    act(() => result.current.toggleOne(emp(1)));
    expect(result.current.isSelected(1)).toBe(false);
    expect(result.current.selectedList).toHaveLength(0);
  });

  it("selects and deselects a whole page", () => {
    const page = [emp(1), emp(2), emp(3)];
    const { result } = renderHook(() => useBulkSelection());

    act(() => result.current.selectMany(page));
    expect(result.current.selectedList).toHaveLength(3);

    act(() => result.current.deselectMany([emp(2)]));
    expect(result.current.selectedList.map((e) => e.id)).toEqual([1, 3]);

    act(() => result.current.clear());
    expect(result.current.selectedList).toHaveLength(0);
  });

  it("clears when the reset key changes (filter/page moved)", () => {
    const { result, rerender } = renderHook(
      (key: string) => useBulkSelection(key),
      { initialProps: "page-1" },
    );
    act(() => result.current.selectMany([emp(1)]));
    expect(result.current.selectedList).toHaveLength(1);

    rerender("page-2");
    expect(result.current.selectedList).toHaveLength(0);
  });

  it("ignores rows without an id", () => {
    const { result } = renderHook(() => useBulkSelection());
    act(() =>
      result.current.toggleOne({ fullName: "Ghost" } as unknown as EmployeeRecord),
    );
    expect(result.current.selectedList).toHaveLength(0);
  });
});
