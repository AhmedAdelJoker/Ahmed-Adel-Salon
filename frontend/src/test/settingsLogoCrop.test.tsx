import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { LogoCropDialog } from "@/features/settings";
import "@/i18n";

describe("LogoCropDialog", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:crop-test");
    URL.revokeObjectURL = vi.fn();
  });

  it("renders the cropper chrome and wires cancel", () => {
    const onCancel = vi.fn();
    const file = new File(["x"], "my-logo.png", { type: "image/png" });

    render(
      <LogoCropDialog open file={file} onCancel={onCancel} onConfirm={() => {}} />,
    );

    expect(screen.getByText("قص شعار المنشأة")).toBeInTheDocument();
    expect(screen.getByLabelText("التكبير")).toBeInTheDocument();
    // Confirm stays disabled until the image metadata has loaded.
    expect(screen.getByRole("button", { name: /استخدام الصورة/ })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("stays mounted closed without a file", () => {
    render(
      <LogoCropDialog open={false} file={null} onCancel={() => {}} onConfirm={() => {}} />,
    );
    expect(screen.queryByText("قص شعار المنشأة")).toBeNull();
  });
});
