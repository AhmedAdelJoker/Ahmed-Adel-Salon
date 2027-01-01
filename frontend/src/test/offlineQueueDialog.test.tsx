import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api", () => ({
  default: { post: vi.fn().mockResolvedValue({ data: {} }) },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 42, role: "cashier" } }),
}));

import OfflineQueueDialog from "@/pages/cashier/POS/components/OfflineQueueDialog";
import api from "@/services/api";
import {
  enqueueOfflineInvoice,
  loadOfflineQueue,
  replayOfflineQueue,
} from "@/lib/offline/invoiceQueue";

const memory = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return memory.size;
  },
  key: (index: number) => Array.from(memory.keys())[index] ?? null,
  getItem: (name: string) => (memory.has(name) ? (memory.get(name) as string) : null),
  setItem: (name: string, value: string) => {
    memory.set(name, String(value));
  },
  removeItem: (name: string) => {
    memory.delete(name);
  },
  clear: () => {
    memory.clear();
  },
};
vi.stubGlobal("localStorage", memoryStorage);
(window as unknown as { localStorage: Storage }).localStorage = memoryStorage;

const renderDialog = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <OfflineQueueDialog open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
};

describe("OfflineQueueDialog", () => {
  beforeEach(() => {
    memory.clear();
  });

  it("lists the signed-in user's queued invoice with its customer", async () => {
    enqueueOfflineInvoice(
      {
        customer_name: "سارة محمد علي",
        payment_method: "cash",
        items: [{ item_type: "product", product_id: 1, quantity: 2 }],
      },
      "key-dialog-1",
      42,
    );

    renderDialog();

    expect(await screen.findByText("سارة محمد علي")).toBeInTheDocument();
    expect(loadOfflineQueue(42)).toHaveLength(1);
  });

  it("hides other users' queued invoices", async () => {
    enqueueOfflineInvoice(
      { customer_name: "عميل آخر", payment_method: "cash", items: [] },
      "key-dialog-2",
      99,
    );

    renderDialog();

    expect(await screen.findByText(/لا توجد فواتير معلقة/)).toBeInTheDocument();
    expect(screen.queryByText("عميل آخر")).not.toBeInTheDocument();
  });

  it("discards only after the second confirm click", async () => {
    enqueueOfflineInvoice(
      {
        customer_name: "سارة محمد علي",
        payment_method: "cash",
        items: [{ item_type: "product", product_id: 1, quantity: 1 }],
      },
      "key-dialog-3",
      42,
    );

    renderDialog();
    expect(await screen.findByText("سارة محمد علي")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /حذف/ }));
    // First click only arms the confirmation.
    expect(loadOfflineQueue(42)).toHaveLength(1);
    expect(await screen.findByText(/تأكيد الحذف نهائيًا/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /تأكيد الحذف نهائيًا/ }));
    await waitFor(() => expect(loadOfflineQueue(42)).toHaveLength(0));
  });

  it("shows a server re-price and approves it explicitly", async () => {
    enqueueOfflineInvoice(
      {
        customer_name: "سارة محمد علي",
        payment_method: "cash",
        items: [{ item_type: "product", product_id: 1, quantity: 1 }],
      },
      "key-dialog-price",
      42,
      100,
    );
    // Replay quotes 130 instead of the 100 the customer saw: the sale is held.
    vi.mocked(api.post).mockResolvedValueOnce({ data: { total_amount: 130 } });
    await replayOfflineQueue(42);

    renderDialog();

    expect(await screen.findByText(/تغيّرت الأسعار/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /اعتماد السعر الجديد/ }));

    await waitFor(() => expect(loadOfflineQueue(42)[0].priceReview).toBeUndefined());
    expect(loadOfflineQueue(42)[0].expectedTotal).toBe(130);
  });
});
