import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import api from "@/services/api";
import { useEmployeeImage } from "@/features/hr/hooks/useEmployeeImage";

vi.mock("@/services/api", () => ({
  default: { post: vi.fn() },
  staticURL: "http://salon.test",
}));

const mockedPost = () =>
  (api as unknown as { post: ReturnType<typeof vi.fn> }).post;

const fileEvent = () => ({
  target: {
    files: [new File(["x"], "photo.jpg", { type: "image/jpeg" })],
    value: "photo.jpg",
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:fake-preview");
  URL.revokeObjectURL = vi.fn();
});

describe("useEmployeeImage", () => {
  it("stores the server URL and swaps the blob preview for it", async () => {
    mockedPost().mockResolvedValue({ data: { url: "/uploads/profiles/x.jpg" } });
    const setFormData = vi.fn();
    const { result } = renderHook(() => useEmployeeImage({ setFormData }));

    await act(async () => {
      await result.current.handleImageChange(fileEvent());
    });

    expect(mockedPost()).toHaveBeenCalledWith(
      "/employees/upload-image",
      expect.any(FormData),
      { headers: { "Content-Type": "multipart/form-data" } },
    );
    const updater = setFormData.mock.calls[0][0] as (p: Record<string, unknown>) => Record<string, unknown>;
    expect(updater({}).profileImageUrl).toBe("/uploads/profiles/x.jpg");
    expect(result.current.imagePreview).toContain("http://salon.test/uploads/profiles/x.jpg?t=");
    expect(result.current.uploading).toBe(false);
  });

  it("clears the preview and the stored URL when the upload fails", async () => {
    mockedPost().mockRejectedValue(new Error("boom"));
    const setFormData = vi.fn();
    const { result } = renderHook(() => useEmployeeImage({ setFormData }));

    await act(async () => {
      await result.current.handleImageChange(fileEvent());
    });

    expect(result.current.imagePreview).toBeNull();
    const updater = setFormData.mock.calls[setFormData.mock.calls.length - 1][0] as (
      p: Record<string, unknown>,
    ) => Record<string, unknown>;
    expect(updater({ profileImageUrl: "/old.jpg" }).profileImageUrl).toBe("");
    expect(result.current.uploading).toBe(false);
  });
});
