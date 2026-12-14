import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import api from "@/services/api";
import { useSavedViews } from "@/features/hr/hooks/useSavedViews";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

function installRealStorage() {
  const store = new Map<string, string>();
  const impl = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(window, "localStorage", {
    value: impl,
    configurable: true,
    writable: true,
  });
  (globalThis as unknown as { localStorage: Storage }).localStorage =
    impl as unknown as Storage;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={
      new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })
    }
  >
    {children}
  </QueryClientProvider>
);

const SNAPSHOT = {
  q: "",
  status: "suspended" as const,
  jobTitle: "barber",
  view: "table" as const,
  department: "الصالون",
  contractSoonOnly: true,
  documentState: "expired",
};

const mockedApi = () => api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  installRealStorage();
  vi.clearAllMocks();
});

describe("useSavedViews (server-backed)", () => {
  it("maps the server list into roster views", async () => {
    mockedApi().get.mockResolvedValue({
      data: [
        {
          id: 7,
          name: "Suspended barbers",
          payload: SNAPSHOT,
        },
      ],
    });
    const { result } = renderHook(() => useSavedViews(), { wrapper });

    await waitFor(() => expect(result.current.views).toHaveLength(1));
    expect(result.current.views[0]).toMatchObject({
      id: "7",
      name: "Suspended barbers",
      status: "suspended",
      department: "الصالون",
      contractSoonOnly: true,
    });
    // And the server list is mirrored locally for an offline reload.
    expect(window.localStorage.getItem("hr.savedViews.v1")).toContain("Suspended barbers");
  });

  it("creates a new view on the server", async () => {
    mockedApi().get.mockResolvedValue({ data: [] });
    mockedApi().post.mockResolvedValue({
      data: { id: 8, name: "Mine", payload: SNAPSHOT },
    });
    const { result } = renderHook(() => useSavedViews(), { wrapper });
    await waitFor(() => expect(mockedApi().get).toHaveBeenCalled());
    // Let the query settle into success so saveView takes the server path.
    // A macrotask flush, not a microtask: under parallel-suite load the
    // fetch promise chain needs a full turn to flip isSuccess.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      await result.current.saveView("Mine", SNAPSHOT);
    });

    expect(mockedApi().post).toHaveBeenCalledWith("/saved-views", {
      kind: "hr_roster",
      name: "Mine",
      payload: SNAPSHOT,
    });
  });

  it("updates in place when the name already exists on the server", async () => {
    mockedApi().get.mockResolvedValue({
      data: [{ id: 7, name: "Mine", payload: SNAPSHOT }],
    });
    mockedApi().put.mockResolvedValue({
      data: { id: 7, name: "Mine", payload: { ...SNAPSHOT, q: "x" } },
    });
    const { result } = renderHook(() => useSavedViews(), { wrapper });
    await waitFor(() => expect(result.current.views).toHaveLength(1));

    await act(async () => {
      await result.current.saveView("Mine", { ...SNAPSHOT, q: "x" });
    });

    expect(mockedApi().post).not.toHaveBeenCalled();
    expect(mockedApi().put).toHaveBeenCalledWith("/saved-views/7", {
      payload: { ...SNAPSHOT, q: "x" },
    });
  });

  it("falls back to the local list when the server is unreachable", async () => {
    window.localStorage.setItem(
      "hr.savedViews.v1",
      JSON.stringify([
        { id: "local-1", name: "Offline view", q: "", status: "active", jobTitle: "", view: "cards" },
      ]),
    );
    mockedApi().get.mockRejectedValue(new Error("network down"));
    const { result } = renderHook(() => useSavedViews(), { wrapper });

    await waitFor(() =>
      expect(result.current.views.map((v) => v.name)).toContain("Offline view"),
    );

    await act(async () => {
      await result.current.saveView("Second", SNAPSHOT);
    });
    expect(mockedApi().post).not.toHaveBeenCalled();
    expect(result.current.views.map((v) => v.name)).toEqual([
      "Second",
      "Offline view",
    ]);
  });
});
