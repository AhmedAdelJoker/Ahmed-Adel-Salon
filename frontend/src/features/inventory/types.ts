/**
 * The product row the inventory API returns (`ProductRead`).
 *
 * `quantity` is in the product's base unit while `cost_price` / `sell_price`
 * describe one pack, and `weight` is how many base units a pack holds. Numeric
 * columns arrive as numbers or numeric strings depending on the driver, so
 * callers always read them through `Number(...)`.
 */
export interface InventoryProduct {
  id: number;
  name: string;
  description?: string | null;
  category?: string | null;
  sku?: string | null;
  company_name?: string | null;
  quantity?: number | string | null;
  unit?: string | null;
  cost_price?: number | string | null;
  sell_price?: number | string | null;
  min_quantity_alert?: number | string | null;
  weight?: number | string | null;
  image_url?: string | null;
  is_active?: boolean | null;
  is_archived?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
  version?: number | null;
}

/** One stock movement as shown in the product history modal. */
export interface InventoryLogRow {
  id: number;
  change_amount: number | string;
  type?: string;
  note?: string | null;
  created_at?: string | null;
}
