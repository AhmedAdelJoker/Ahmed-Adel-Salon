/**
 * Normalize API object keys to the snake_case contract the UI reads.
 *
 * Most endpoints in this product serialize SQLAlchemy models directly and
 * return snake_case. The payroll endpoints (and salary advances) additionally
 * run through Pydantic schemas with `alias_generator=to_camel`, so the same
 * screen received `employeeNameSnapshot` from one call and `full_name` from
 * another. The payroll table read `employee_name_snapshot`, got `undefined`,
 * and rendered an empty sheet — while the API looked perfectly healthy.
 *
 * Normalizing at the service boundary keeps the UI contract single-shaped
 * without changing the wire format existing API clients already depend on.
 */

const CAMEL_BOUNDARY = /([a-z0-9])([A-Z])/g;

export function camelToSnakeKey(key: string): string {
  // Already-snake keys (employee_id, net_salary) pass through untouched.
  if (!/[A-Z]/.test(key)) return key;
  return key.replace(CAMEL_BOUNDARY, "$1_$2").toLowerCase();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Recursively rename object keys. Values, arrays and dates are preserved.
 * When both spellings are present, the snake_case key wins so a deliberate
 * field is never overwritten by an alias.
 */
export function normalizeKeysToSnake<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeKeysToSnake(item)) as unknown as T;
  }
  if (!isPlainObject(value)) return value;

  const result: Record<string, unknown> = {};
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = camelToSnakeKey(rawKey);
    if (key !== rawKey && Object.prototype.hasOwnProperty.call(result, key)) continue;
    result[key] = normalizeKeysToSnake(rawValue);
  }
  return result as T;
}
