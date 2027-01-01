import { describe, expect, it } from "vitest";

import { checkoutGate } from "@/features/pos/utils";

describe("checkoutGate (POS-21)", () => {
  it("opens the approval flow only for the gate a token can clear", () => {
    expect(
      checkoutGate({
        code: "MANAGER_APPROVAL_REQUIRED",
        response: { status: 403 },
      }),
    ).toBe("manager_approval");
  });

  it("keeps the cashier discount cap out of the approval dialog", () => {
    expect(
      checkoutGate({
        code: "DISCOUNT_LIMIT_EXCEEDED",
        response: { status: 403 },
      }),
    ).toBe("discount_limit");
  });

  it("ignores non-403 and unlabelled failures", () => {
    expect(checkoutGate(undefined)).toBeNull();
    expect(checkoutGate({ response: { status: 400 } })).toBeNull();
    // An unknown 403 must not promise an approval that cannot help.
    expect(checkoutGate({ response: { status: 403 } })).toBeNull();
  });
});
