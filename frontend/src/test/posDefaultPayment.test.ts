import { describe, expect, it } from "vitest";
import {
  normalizeDefaultPaymentMethod,
  ownerDefaultPaymentMethod,
} from "@/features/pos/domain/pricing";

describe("normalizeDefaultPaymentMethod", () => {
  it("maps financial-rules tender names onto the till vocabulary", () => {
    expect(normalizeDefaultPaymentMethod("cash")).toBe("cash");
    expect(normalizeDefaultPaymentMethod("card")).toBe("card");
    expect(normalizeDefaultPaymentMethod("mada")).toBe("card");
    expect(normalizeDefaultPaymentMethod("bank_card")).toBe("card");
    expect(normalizeDefaultPaymentMethod("wallet")).toBe("wallet");
    expect(normalizeDefaultPaymentMethod("vodafone_cash")).toBe("wallet");
    expect(normalizeDefaultPaymentMethod("instapay")).toBe("bank_transfer");
    expect(normalizeDefaultPaymentMethod("bank_transfer")).toBe(
      "bank_transfer",
    );
  });

  it("falls back to cash for unknown or missing values", () => {
    expect(normalizeDefaultPaymentMethod("carrier_pigeon")).toBe("cash");
    expect(normalizeDefaultPaymentMethod(null)).toBe("cash");
    expect(normalizeDefaultPaymentMethod(undefined)).toBe("cash");
    expect(normalizeDefaultPaymentMethod("")).toBe("cash");
  });

  it("is case and whitespace tolerant", () => {
    expect(normalizeDefaultPaymentMethod("  Card ")).toBe("card");
    expect(normalizeDefaultPaymentMethod("INSTAPAY")).toBe("bank_transfer");
  });
});

describe("ownerDefaultPaymentMethod", () => {
  it("reads the mirrored snake_case column first, then camelCase", () => {
    expect(ownerDefaultPaymentMethod({ default_payment_method: "mada" })).toBe(
      "card",
    );
    expect(ownerDefaultPaymentMethod({ defaultPaymentMethod: "instapay" })).toBe(
      "bank_transfer",
    );
    expect(ownerDefaultPaymentMethod(null)).toBe("cash");
    expect(ownerDefaultPaymentMethod(undefined)).toBe("cash");
  });
});
