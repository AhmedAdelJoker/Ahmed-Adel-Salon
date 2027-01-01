import { useBlocker } from "react-router-dom";

/**
 * Blocks in-app navigation away from the current page while `when` is true.
 *
 * Requires a data router (`createBrowserRouter`/`createMemoryRouter` +
 * `RouterProvider`), which the app shell uses. Tab switches inside a page
 * change only the query string and are deliberately not blocked: forms keep
 * their state across tabs, and the page owns any dirty indicator.
 *
 * Usage:
 *   const blocker = useUnsavedChangesBlocker(anyDirty);
 *   blocker.state === "blocked" → show dialog
 *   confirm → blocker.proceed(); cancel → blocker.reset();
 */
export function useUnsavedChangesBlocker(when: boolean) {
  return useBlocker(
    ({ currentLocation, nextLocation }) =>
      when && currentLocation.pathname !== nextLocation.pathname,
  );
}
