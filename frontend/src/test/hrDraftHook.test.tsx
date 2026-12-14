import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useEmployeeDraft } from "@/features/hr/hooks/useEmployeeDraft";
import {
  readEmployeeDraft,
  writeEmployeeDraft,
} from "@/features/hr/utils/draft";

function setup(overrides: Record<string, unknown> = {}) {
  const args = {
    editingEmp: null,
    formData: { fullName: "New Person", phonePrimary: "01012345678" },
    activeTab: "work",
    customJobTitle: false,
    setFormData: vi.fn(),
    setCustomJobTitle: vi.fn(),
    setActiveTab: vi.fn(),
    setIsModalOpen: vi.fn(),
    ...overrides,
  };
  const hook = renderHook(() => useEmployeeDraft(args as never));
  return { args, ...hook };
}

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

beforeEach(() => {
  installRealStorage();
  window.localStorage.clear();
});

describe("useEmployeeDraft", () => {
  it("saveDraft writes the live form, stamps the time and closes the dialog", () => {
    const { result, args } = setup();

    let ok: boolean | undefined;
    act(() => {
      ok = result.current.saveDraft();
    });

    expect(ok).toBe(true);
    expect(readEmployeeDraft()?.formData.fullName).toBe("New Person");
    expect(result.current.draftSavedAt).not.toBeNull();
    expect(args.setIsModalOpen).toHaveBeenCalledWith(false);
  });

  it("saveDraft refuses while editing an existing employee", () => {
    const { result, args } = setup({ editingEmp: { id: 7 } });

    let ok: boolean | undefined;
    act(() => {
      ok = result.current.saveDraft();
    });

    expect(ok).toBe(false);
    expect(readEmployeeDraft()).toBeNull();
    expect(args.setIsModalOpen).not.toHaveBeenCalled();
  });

  it("resumeDraft merges the saved form onto the defaults, not an empty shell", () => {
    writeEmployeeDraft({
      formData: { fullName: "Saved Name" },
      activeTab: "financial",
      customJobTitle: true,
    });
    const { result, args } = setup();

    act(() => {
      result.current.resumeDraft();
    });

    const applied = (args.setFormData as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(applied.fullName).toBe("Saved Name");
    // Fields the draft predates still arrive from defaultForm.
    expect(applied).toHaveProperty("jobTitle");
    expect(args.setActiveTab).toHaveBeenCalledWith("financial");
    expect(args.setCustomJobTitle).toHaveBeenCalledWith(true);
    expect(args.setIsModalOpen).toHaveBeenCalledWith(true);
  });

  it("offer then dismiss clears both the prompt and the stored draft", () => {
    writeEmployeeDraft({
      formData: { fullName: "Saved Name" },
      activeTab: "personal",
      customJobTitle: false,
    });
    const { result } = setup();

    act(() => {
      result.current.offerDraftIfAny();
    });
    expect(result.current.draftOffer?.formData.fullName).toBe("Saved Name");

    act(() => {
      result.current.dismissDraft();
    });
    expect(result.current.draftOffer).toBeNull();
    expect(readEmployeeDraft()).toBeNull();
  });

  it("keepDraftOnClose keeps only a form with something in it", () => {
    const empty = setup({
      formData: { fullName: "", phonePrimary: "", jobTitle: "barber" },
    });
    act(() => {
      empty.result.current.keepDraftOnClose();
    });
    expect(readEmployeeDraft()).toBeNull();

    const started = setup();
    act(() => {
      started.result.current.keepDraftOnClose();
    });
    expect(readEmployeeDraft()?.formData.fullName).toBe("New Person");
    expect(started.result.current.draftSavedAt).not.toBeNull();
  });
});
