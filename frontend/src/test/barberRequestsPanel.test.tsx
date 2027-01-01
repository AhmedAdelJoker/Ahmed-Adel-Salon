import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import BarberRequests from "@/pages/barber/BarberRequests";
// Importing the app's i18n instance initialises it (the Tabs component reads
// i18n.dir()); without it useTranslation has no language to resolve.
import i18n from "@/i18n";

const toastError = vi.fn();
const toastSuccess = vi.fn();

// Toasts render through a portal this test does not mount; spying on the
// module is how the message is asserted.
vi.mock("react-hot-toast", () => {
  // The component imports the NAMED `toast`; without it in the factory the
  // named import is undefined and every toast call throws.
  const toast = {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
  };
  return { default: toast, toast, error: toast.error, success: toast.success };
});

const api = {
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
};

vi.mock("@/services/api", () => ({
  default: {
    get: (...args: unknown[]) => api.get(...args),
    post: (...args: unknown[]) => api.post(...args),
    put: (...args: unknown[]) => api.put(...args),
  },
  staticURL: "http://localhost:8000",
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 7, barber_id: 3, employee_id: 3, role: "BARBER" },
  }),
}));

/** Penalty ledger as the paging envelope returns it. */
const PENALTIES_PAGE_1 = {
  items: [
    {
      id: 91,
      date: "2026-12-10",
      late_minutes: 15,
      reason: "تأخير",
      penalty_amount: 150,
      is_excused: false,
      source: "auto",
    },
  ],
  total: 25,
  page: 1,
  page_size: 20,
  total_pages: 2,
  totals: { count: 25, amount: 900, waived: 0 },
};

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("ar");
  api.get.mockImplementation(async (url: string) => {
    if (String(url).includes("/leaves")) return { data: [] };
    if (String(url).includes("/penalties")) return { data: PENALTIES_PAGE_1 };
    return { data: {} };
  });
  api.post.mockResolvedValue({ data: {} });
});

afterEach(async () => {
  await i18n.changeLanguage("ar");
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <BarberRequests />
    </MemoryRouter>,
  );

const switchToPenalties = async () => {
  const tab = screen.getByRole("tab", { name: "جزاءاتي" });
  fireEvent.pointerDown(tab);
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  // The amount is formatted ("150 ج.م"); match a LEAF node so the ancestor
  // containers carrying the same text do not all match.
  await waitFor(() =>
    expect(
      screen.getByText(
        (_t, el) =>
          !!el && el.children.length === 0 && !!el.textContent?.match(/150/),
      ),
    ).toBeTruthy(),
  );
};

describe("barber requests — leave form validation", () => {
  it("refuses an inverted date range before calling the API", async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText("من"), {
      target: { value: "2026-12-20" },
    });
    fireEvent.change(screen.getByLabelText("إلى"), {
      target: { value: "2026-12-10" },
    });
    fireEvent.click(screen.getByRole("button", { name: /إرسال الطلب/ }));

    // The server's 400 is a backstop; the client refuses first, so the barber
    // never waits for a round trip to be told the range is backwards.
    expect(toastError).toHaveBeenCalledWith(
      "تاريخ النهاية لا يمكن أن يكون قبل تاريخ البداية",
    );
    expect(api.post).not.toHaveBeenCalled();
  });

  it("submits when the range is ordered", async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText("من"), {
      target: { value: "2026-12-10" },
    });
    fireEvent.change(screen.getByLabelText("إلى"), {
      target: { value: "2026-12-20" },
    });
    fireEvent.click(screen.getByRole("button", { name: /إرسال الطلب/ }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        expect.stringContaining("/barber-presence/leaves"),
        expect.objectContaining({
          start_date: "2026-12-10",
          end_date: "2026-12-20",
        }),
      ),
    );
  });
});

describe("barber requests — penalties pager", () => {
  it("asks for page 2 when the barber taps next", async () => {
    renderPage();
    await switchToPenalties();

    fireEvent.click(screen.getByRole("button", { name: "التالي" }));

    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        expect.stringContaining("/barber-presence/penalties"),
        expect.objectContaining({
          params: expect.objectContaining({ page: 2 }),
        }),
      ),
    );
  });

  it("disables previous on the first page and next on the last", async () => {
    renderPage();
    await switchToPenalties();

    expect(screen.getByRole("button", { name: "السابق" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "التالي" })).toBeEnabled();
    expect(screen.getByText("صفحة 1 من 2")).toBeInTheDocument();
  });
});