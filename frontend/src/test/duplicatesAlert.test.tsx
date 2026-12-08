import { beforeEach, describe, expect, it } from "vitest";
import "@/i18n";
import { render, screen } from "@testing-library/react";
import i18n from "@/i18n";
import { DuplicatesAlert } from "@/features/customers";

describe("DuplicatesAlert truncation notice", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ar");
  });

  it("says more groups may exist only when the scan reports truncation", () => {
    const { rerender } = render(
      <DuplicatesAlert groupCount={1} customerCount={2} />,
    );
    expect(screen.queryByText(/فيه مجموعات إضافية/)).toBeNull();

    rerender(<DuplicatesAlert groupCount={1} customerCount={2} truncated />);
    expect(screen.getByText(/فيه مجموعات إضافية/)).toBeTruthy();
  });
});
