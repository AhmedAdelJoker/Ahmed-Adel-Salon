import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Link, RouterProvider } from "react-router-dom";

import Settings from "@/pages/common/Settings";
import "@/i18n";

vi.mock("@/services/api", () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
  },
  staticURL: "http://localhost:8000",
}));

vi.mock("@/services/apiAdapter", () => ({
  adaptObject: (res: unknown, fallback: unknown) => res ?? fallback,
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { role: "OWNER", username: "ahmed" },
    refreshUser: vi.fn(async () => {}),
    logout: vi.fn(),
  }),
}));

vi.mock("@/context/PreferencesContext", () => ({
  usePreferences: () => ({
    preferences: { language: "ar", notifications_enabled: true },
    updatePreferences: vi.fn(),
    setLanguage: vi.fn(),
    saving: false,
  }),
}));

vi.mock("@/features/security", () => ({
  TwoFactorPanel: () => <div>two-factor-panel</div>,
}));

vi.mock("@/features/settings/personal/AppearanceTab", () => ({
  AppearanceTab: () => <div>appearance-panel</div>,
}));

vi.mock("react-hot-toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  Toaster: () => null,
}));

const api = (
  await import("@/services/api")
).default as unknown as {
  get: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
};

const profilePayload = {
  full_name: "Ahmed Adel",
  username: "ahmed",
  email: "ahmed@example.com",
  display_name: "",
  bio_ar: "",
  profile_image_url: "",
};

function renderPersonalSettings(entry = "/settings?tab=profile") {
  const router = createMemoryRouter(
    [
      {
        path: "/settings",
        element: (
          <>
            <Link to="/appearance">leave-page</Link>
            <Settings />
          </>
        ),
      },
      { path: "/appearance", element: <div>away-page</div> },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue(profilePayload);
  api.put.mockResolvedValue(profilePayload);
  api.post.mockResolvedValue({});
});

describe("Personal settings page", () => {
  it("loads the profile and marks the tab dirty after an edit", async () => {
    renderPersonalSettings();
    const nameInput = await screen.findByLabelText(/الاسم الكامل/);
    await waitFor(() => expect(nameInput).toHaveValue("Ahmed Adel"));

    fireEvent.change(nameInput, { target: { value: "Ahmed A." } });

    expect(screen.getByText(/غير محفوظ · 1/)).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /الملف الشخصي/ }),
    ).toHaveAccessibleName(/غير محفوظ/);
  });

  it("serves appearance from its own tab, not from preferences", async () => {
    renderPersonalSettings("/settings?tab=appearance");
    expect(await screen.findByText("appearance-panel")).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(4);

    fireEvent.click(screen.getByRole("tab", { name: /التفضيلات/ }));
    await waitFor(() => expect(screen.queryByText("appearance-panel")).toBeNull());
  });

  it("jumps to a section through settings search", async () => {
    renderPersonalSettings();
    await screen.findByLabelText(/الاسم الكامل/);

    const search = screen.getByRole("combobox", {
      name: /ابحث في إعدادات الحساب/,
    });
    fireEvent.change(search, { target: { value: "السمة" } });

    const option = await screen.findByRole("option", { name: /السمة/ });
    fireEvent.click(option);

    expect(await screen.findByText("appearance-panel")).toBeInTheDocument();
  });

  it("blocks leaving the page while the profile is dirty", async () => {
    renderPersonalSettings();
    const nameInput = await screen.findByLabelText(/الاسم الكامل/);
    await waitFor(() => expect(nameInput).toHaveValue("Ahmed Adel"));
    fireEvent.change(nameInput, { target: { value: "Ahmed A." } });

    fireEvent.click(screen.getByRole("link", { name: "leave-page" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("لديك تغييرات غير محفوظة")).toBeInTheDocument();
    expect(screen.queryByText("away-page")).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "العودة والإكمال" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("away-page")).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "leave-page" }));
    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(confirmDialog).getByRole("button", { name: "متابعة بدون حفظ" }),
    );
    expect(await screen.findByText("away-page")).toBeInTheDocument();
  });
});
