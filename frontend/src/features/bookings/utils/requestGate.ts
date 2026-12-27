/**
 * Latest-request-only gate for async lookups (conflict check, available
 * slots).
 *
 * Two responses can arrive out of order when the cashier edits the form
 * while a request is in flight; only the newest request may write the
 * result into state, otherwise an old conflict/slot list overwrites the
 * current one.
 */
export interface RequestGate {
  /** Start a request and get its token. */
  begin(): number;
  /** True when no newer request has started since `token`. */
  isCurrent(token: number): boolean;
}

export function createRequestGate(): RequestGate {
  let latest = 0;
  return {
    begin: () => {
      latest += 1;
      return latest;
    },
    isCurrent: (token: number) => token === latest,
  };
}
