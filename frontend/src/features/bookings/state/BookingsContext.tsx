import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useBookingsData } from "@/features/bookings/hooks/useBookingsData";

/**
 * Bookings surface store.
 *
 * The page used to destructure ~90 values from `useBookingsData` and hand
 * them down as props (22 to the toolbar alone). The provider now owns the
 * single hook instance and the presentational components read what they
 * need via `useBookings()` — same values, no prop drilling, and the types
 * come from the hook itself instead of per-component `any` prop bags.
 */
export type BookingsData = ReturnType<typeof useBookingsData>;

const BookingsContext = createContext<BookingsData | null>(null);

export function BookingsProvider({ children }: { children: ReactNode }) {
  const data = useBookingsData();
  return (
    <BookingsContext.Provider value={data}>{children}</BookingsContext.Provider>
  );
}

export function useBookings(): BookingsData {
  const ctx = useContext(BookingsContext);
  if (!ctx) {
    throw new Error("useBookings must be used within <BookingsProvider>");
  }
  return ctx;
}
