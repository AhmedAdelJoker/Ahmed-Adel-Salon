import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { digitsOnly } from "@/features/hr/utils/digits";
import type { ID } from "@/types/common";
import type { CustomerRecord } from "@/features/pos/types";

/** Digits only: the phone matcher must not care about spaces or dashes, and
 * Arabic-Indic numerals typed on an Arabic keyboard are the same number. */
const digitsOf = (value: unknown): string => digitsOnly(String(value ?? ""));

const fullNameOf = (record: CustomerRecord | null): string => {
  if (!record) return "";
  return `${String(record.first_name ?? record.firstName ?? "").trim()} ${String(
    record.last_name ?? record.lastName ?? "",
  ).trim()}`.trim();
};

export interface POSCustomerLookupDeps {
  customerPhone: string;
  isCustomerLocked: boolean;
  setCustomerMatch: Dispatch<SetStateAction<CustomerRecord | null>>;
  setSelectedCustomer: Dispatch<SetStateAction<CustomerRecord | null>>;
  setSelectedCustomerId: Dispatch<SetStateAction<string>>;
  setCustomerName: Dispatch<SetStateAction<string>>;
  setCustomerPhone: Dispatch<SetStateAction<string>>;
  setCustomerLookupLoading: Dispatch<SetStateAction<boolean>>;
  setCustomerLookupError: Dispatch<SetStateAction<string | null>>;
}

/**
 * Customer resolution for the till: phone-number lookup (debounced) and
 * session-customer hydration. Extracted from usePOSLogic so the main hook
 * keeps only till state; the setters stay owned by the caller.
 *
 * `sessionCustomerRequest` guards the async hydration: switching sessions
 * quickly increments it (clearSaleState/loadSession do) so a stale
 * response can never land in `selectedCustomer`.
 */
export function usePOSCustomerLookup(deps: POSCustomerLookupDeps) {
  const { t } = useTranslation("pos");
  const {
    customerPhone,
    isCustomerLocked,
    setCustomerMatch,
    setSelectedCustomer,
    setSelectedCustomerId,
    setCustomerName,
    setCustomerPhone,
    setCustomerLookupLoading,
    setCustomerLookupError,
  } = deps;

  const sessionCustomerRequest = useRef(0);

  /**
   * Resolve the phone number against the customer table.
   *
   * A matched number attaches the existing row (and its loyalty tier) to the
   * sale; an unmatched number simply stays in the form and the invoice
   * endpoint creates the customer. Session sales are excluded: the appointment
   * already owns the customer, and the field is read-only there.
   */
  useEffect(() => {
    if (isCustomerLocked) {
      setCustomerLookupLoading(false);
      setCustomerLookupError(null);
      setCustomerMatch(null);
      return;
    }

    const digits = digitsOf(customerPhone);
    if (digits.length < 7) {
      setCustomerMatch(null);
      setCustomerLookupLoading(false);
      setCustomerLookupError(null);
      setSelectedCustomer(null);
      setSelectedCustomerId("walk_in");
      return;
    }

    let cancelled = false;
    // The typed number changed, so any previously matched customer is stale
    // until this lookup answers. Clearing here keeps the loyalty line and the
    // total from briefly reflecting the wrong buyer.
    setCustomerMatch(null);
    setSelectedCustomer(null);
    setSelectedCustomerId("walk_in");
    setCustomerLookupLoading(true);

    const timer = setTimeout(async () => {
      try {
        const response = await api.get("/customers/search", {
          params: { phone: digits },
        });
        if (cancelled) return;
        const rows = adaptList(response);
        const match =
          rows.find((row: CustomerRecord) =>
            digitsOf(row.phone) === digits ||
            digitsOf(row.second_phone ?? row.secondPhone) === digits,
          ) ?? null;
        setCustomerMatch(match);
        setCustomerLookupError(null);
        if (match) {
          setSelectedCustomer(match);
          setSelectedCustomerId(
            String(match.customer_id ?? match.id ?? "walk_in"),
          );
          // Keep a name the cashier already typed; only fill a blank one.
          setCustomerName((prev) => prev.trim() || fullNameOf(match));
        }
      } catch (error) {
        if (cancelled) return;
        console.error("POS phone lookup failed:", error);
        setCustomerMatch(null);
        setCustomerLookupError(
          loadErrorMessage(error, t("customer.lookup_error")),
        );
      } finally {
        if (!cancelled) setCustomerLookupLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    customerPhone,
    isCustomerLocked,
    t,
    setCustomerMatch,
    setSelectedCustomer,
    setSelectedCustomerId,
    setCustomerName,
    setCustomerLookupLoading,
    setCustomerLookupError,
  ]);

  /** Load the loyalty/contact record for a session's customer. */
  const hydrateSessionCustomer = useCallback(
    async (customerId: ID, requestId: number) => {
      try {
        const response = await api.get(`/customers/${customerId}`);
        if (requestId !== sessionCustomerRequest.current) return;
        const record = (response.data?.data ?? response.data) as CustomerRecord;
        if (!record || typeof record !== "object") return;
        setSelectedCustomer(record);
        setSelectedCustomerId(
          String(record.customer_id ?? record.id ?? customerId),
        );
        setCustomerName((prev) => prev.trim() || fullNameOf(record));
        setCustomerPhone((prev) => prev.trim() || String(record.phone ?? ""));
        setCustomerLookupError(null);
      } catch (error) {
        if (requestId !== sessionCustomerRequest.current) return;
        console.error("POS session customer load failed:", error);
        // Non-fatal: the session's snapshot name on the appointment is still
        // usable. Surface it so the cashier knows loyalty may not be shown.
        setCustomerLookupError(
          loadErrorMessage(error, t("customer.lookup_error")),
        );
      }
    },
    [
      t,
      setSelectedCustomer,
      setSelectedCustomerId,
      setCustomerName,
      setCustomerPhone,
      setCustomerLookupError,
    ],
  );

  /** Public wrapper: hydrate an existing customer by id into the till. */
  const loadCustomerById = useCallback(
    (customerId: ID) => {
      if (!customerId) return;
      sessionCustomerRequest.current += 1;
      void hydrateSessionCustomer(customerId, sessionCustomerRequest.current);
    },
    [hydrateSessionCustomer],
  );

  return {
    hydrateSessionCustomer,
    loadCustomerById,
    sessionCustomerRequest: sessionCustomerRequest as MutableRefObject<number>,
  };
}
