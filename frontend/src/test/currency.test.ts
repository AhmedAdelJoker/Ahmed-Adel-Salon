import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { formatCurrency } from "@/lib/core/utils";
import { formatEmployeeMoney } from "@/features/hr/utils/helpers";
import { compactTick } from "@/features/financial-reports/utils";
import { printMoney } from "@/lib/print/a4";
import { cashierDiscountAllowance } from "@/features/pos/utils";
import {
  getCurrency,
  setCurrency,
  currencyLabel,
  onCurrencyChange,
  __resetCurrencyForTests,
} from "@/lib/core/currency";

/**
 * The currency column on `business_settings` has existed since the beginning and
 * the settings screen has had a currency picker since the beginning, and for all
 * of that time `formatCurrency` printed `ج.م` unconditionally. An owner could
 * change the setting to SAR, save it, reload, and every price on every screen
 * stayed in Egyptian pounds. Nothing failed; the setting simply had no reader.
 *
 * These tests exist so that cannot come back silently. The hardcoded-label tests
 * are the part that matters most: a formatter that reads the setting is worth
 * nothing if half the prices on screen are still literal strings.
 */
describe("currency", () => {
  beforeEach(() => {
    __resetCurrencyForTests();
  });

  afterEach(() => {
    __resetCurrencyForTests();
  });

  describe("formatCurrency", () => {
    it("defaults to EGP, which is the backend column default", () => {
      expect(formatCurrency(100)).toBe("100 ج.م");
    });

    it("follows the salon's currency", () => {
      setCurrency("SAR");
      expect(formatCurrency(100)).toBe("100 ر.س");
      expect(formatCurrency(100)).not.toContain("ج.م");
    });

    it("keeps the currency after the number, not before", () => {
      // The reason `style: "currency"` is not used: browsers emit bidi markers
      // and reorder the symbol. A change here is the whole reason this helper
      // exists, and it fails silently -- the number is still right, it is just
      // on the wrong side of the cell in an RTL layout.
      setCurrency("USD");
      const rendered = formatCurrency(1234.5);
      expect(rendered.indexOf("1,235")).toBeLessThan(rendered.indexOf("$"));
    });

    it("shows the nearest whole number without decimal places", () => {
      expect(formatCurrency(10)).toBe("10 " + currencyLabel());
      expect(formatCurrency(10.5)).toBe("11 " + currencyLabel());
      expect(formatCurrency("10")).toBe("10 " + currencyLabel());
    });

    it("rounds to the nearest whole number rather than truncating it", () => {
      expect(formatCurrency(10.49)).toBe("10 " + currencyLabel());
      expect(formatCurrency(10.5)).toBe("11 " + currencyLabel());
    });

    it("puts the minus sign in front, outside the number", () => {
      expect(formatCurrency(-50)).toBe("-50 " + currencyLabel());
      expect(formatCurrency(-50.6)).toBe("-51 " + currencyLabel());
    });

    it("accepts a string, because invoices arrive as decimals", () => {
      expect(formatCurrency("250.5")).toBe("251 " + currencyLabel());
    });

    it("survives a null or undefined total", () => {
      expect(formatCurrency(null)).toBe("0 " + currencyLabel());
      expect(formatCurrency(undefined)).toBe("0 " + currencyLabel());
    });

    it("an explicit code still overrides the salon setting", () => {
      setCurrency("EGP");
      // One consumer needs to render in the salon's currency while a report is
      // filtered to another; the parameter is the escape hatch for that.
      expect(formatCurrency(100, "USD")).toBe("100 $");
    });
  });

  describe("currency presentation helpers", () => {
    it("prints the same whole-number currency as the screen", () => {
      expect(printMoney(55.5)).toBe("56 " + currencyLabel());
      expect(printMoney(-50.6)).toBe("-51 " + currencyLabel());
      expect(printMoney("250.5")).toBe("251 " + currencyLabel());
    });

    it("keeps employee money whole while preserving the reader's language", () => {
      expect(formatEmployeeMoney(55.5, "en-US", "en")).toBe("56 EGP");
      expect(formatEmployeeMoney(-50.6, "en-US", "en")).toBe("-51 EGP");
      expect(formatEmployeeMoney("250.5", "en-US", "ar")).toBe("251 ج.م");
    });

    it("rounds the cashier limit label without changing enforcement", () => {
      const allowance = cashierDiscountAllowance({
        cashierDiscountLimitType: "fixed",
        cashierDiscountLimitValue: 10.5,
      }, 99.99);
      expect(allowance.allowed).toBe(10.5);
      expect(allowance.label).toBe("11 " + currencyLabel());
    });

    it("uses whole-number compact chart ticks", () => {
      expect(compactTick(55.5)).toBe("56");
      expect(compactTick(1500)).toBe("2k");
      expect(compactTick(1500000)).toBe("2M");
      expect(compactTick(-1500)).toBe("-2k");
    });
  });

  describe("setCurrency", () => {
    it("reports whether anything changed", () => {
      expect(setCurrency("EGP")).toBe(false);
      expect(setCurrency("USD")).toBe(true);
      expect(setCurrency("usd")).toBe(false);
    });

    it("is case and whitespace insensitive", () => {
      setCurrency("  sar ");
      expect(getCurrency()).toBe("SAR");
    });

    it("falls back to EGP for an empty value rather than rendering nothing", () => {
      setCurrency("USD");
      setCurrency("");
      expect(getCurrency()).toBe("EGP");
      setCurrency(undefined);
      expect(getCurrency()).toBe("EGP");
    });

    it("keeps an unknown code, so the salon sees the code rather than the wrong currency", () => {
      // Better "100 XYZ" than "100 ج.م": one is obviously unconfigured, the
      // other is confidently wrong about the money.
      setCurrency("XYZ");
      expect(formatCurrency(100)).toBe("100 XYZ");
    });
  });

  describe("currencyLabel", () => {
    it("translates the currencies this app offers", () => {
      expect(currencyLabel("EGP")).toBe("ج.م");
      expect(currencyLabel("SAR")).toBe("ر.س");
      expect(currencyLabel("AED")).toBe("د.إ");
      expect(currencyLabel("USD")).toBe("$");
    });

    it("accepts an explicit code", () => {
      setCurrency("EGP");
      expect(currencyLabel("EUR")).toBe("€");
    });
  });

  describe("onCurrencyChange", () => {
    it("notifies on a real change and not on a no-op", () => {
      const seen: string[] = [];
      const stop = onCurrencyChange((code) => seen.push(code));
      setCurrency("USD");
      setCurrency("USD");
      setCurrency("SAR");
      stop();
      expect(seen).toEqual(["USD", "SAR"]);
    });

    it("unsubscribes", () => {
      let calls = 0;
      const stop = onCurrencyChange(() => {
        calls += 1;
      });
      setCurrency("USD");
      stop();
      setCurrency("SAR");
      expect(calls).toBe(1);
    });
  });
});
