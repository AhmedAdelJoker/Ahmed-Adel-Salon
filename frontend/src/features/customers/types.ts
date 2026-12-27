/**
 * Shared customer record shapes for the customers feature.
 *
 * `Customer` is the canonical API row used by the list, cards, table and
 * details dialog. `CustomerRecordLike` is intentionally permissive: several
 * legacy callers still pass partial objects ({id}/{name}/legacy spend keys),
 * and the helpers in utils/customer.ts normalise those shapes at runtime.
 */

export interface Customer {
  customer_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  second_phone?: string | null;
  email?: string | null;
  notes?: string | null;
  address?: string | null;
  loyalty_points: number;
  lifetime_spend: number;
  visits_count: number;
  current_tier: string;
  cancellation_count: number;
  created_at: string;
  updated_at?: string | null;
  is_deleted?: boolean;
  deleted_at?: string | null;
  deleted_by_user_id?: number | null;
  archive_reason?: string | null;
  deleted_by?: CustomerDeletedBy | null;
  // Legacy/alias fields still emitted by some endpoints and consumed by
  // the display helpers (`customer.visits`, `customer.total_spend`, ...).
  id?: number;
  name?: string;
  visits?: number;
  total_spend?: number;
  totalSpend?: number;
  last_visit?: string | null;
  last_visit_at?: string | null;
  appointments?: CustomerAppointmentLike[];
  [key: string]: unknown;
}

export interface CustomerDeletedBy {
  id: number;
  username: string;
  full_name?: string | null;
  /**
   * Role code of the actor (backend `UserBrief.role`, added additively and
   * optional — older rows/endpoints may omit it). Rendered through
   * `roleTranslationKey`, so any known code resolves to a label.
   */
  role?: string | null;
}

export interface CustomerAppointmentLike {
  id?: number;
  status?: string | null;
  appointment_date?: string | null;
  created_at?: string | null;
  [key: string]: unknown;
}

/** Permissive structural view accepted by the legacy display helpers. */
export type CustomerRecordLike = Partial<Customer> & {
  customer_id?: number;
  id?: number;
  invoiceId?: number;
  name?: string;
  first_name?: string;
  last_name?: string;
  phone?: string | null;
  second_phone?: string | null;
};

export interface CustomerActivityLog {
  id?: number;
  action?: string | null;
  description?: string | null;
  user_name?: string | null;
  created_at?: string | null;
  date?: string | null;
  [key: string]: unknown;
}

export interface CustomerInvoiceSummary {
  id?: number;
  invoice_no?: string | null;
  created_at?: string | null;
  date?: string | null;
  discount_amount?: number | null;
  discount?: number | null;
  discount_type?: string | null;
  [key: string]: unknown;
}

export type { CustomerStats } from "@/features/customers/hooks/useCustomersList";
