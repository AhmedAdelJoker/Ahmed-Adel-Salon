/**
 * Status surfaces must pair `bg-*-soft` with the contrast-checked
 * `text-*-content` token, not the mid-tone accent colour.
 *
 * Measured before this guard (light theme): warning badge 3.07:1 and info
 * badge 3.84:1 -- below WCAG AA 4.5:1 for their 9-10px text. The dialog close
 * icon was 2.56:1. The *-content tokens are the pair the status backgrounds
 * were designed around (see tokens.css / base.css).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";

import { badgeVariants } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

describe("status surface contrast contract", () => {
  it.each([
    ["warning", "text-warning-content"],
    ["info", "text-info-content"],
    ["danger", "text-danger-content"],
    ["success", "text-success-content"],
  ] as const)("%s badge pairs its background with the content token", (variant, token) => {
    expect(badgeVariants({ variant })).toContain(token);
  });

  it("dialog close button uses theme tokens instead of a fixed low-contrast slate", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>العنوان</DialogTitle>
          <DialogDescription>الوصف</DialogDescription>
          نص
        </DialogContent>
      </Dialog>,
    );

    const close = screen.getByRole("button", { name: /إغلاق|close/i });
    expect(close.className).toContain("text-content-secondary");
    expect(close.className).not.toContain("text-slate-400");
  });
});
