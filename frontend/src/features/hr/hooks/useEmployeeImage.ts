import { useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { staticURL } from "@/services/api";
import { uploadEmployeeImage } from "@/features/hr/api/employees";
import { validateImageSize } from "@/lib/media/upload";
import type { EmployeeRecord } from "@/types/employee";

/**
 * Employee photo upload: instant local preview, server upload, then the
 * stored URL replaces the blob — and a failed upload honestly clears the
 * preview instead of leaving an unattached photo on screen.
 */
export function useEmployeeImage({
  setFormData,
}: {
  setFormData: Dispatch<SetStateAction<EmployeeRecord>>;
}) {
  const { t } = useTranslation("owner");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleImageChange = async (e: any) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!validateImageSize(file)) {
      e.target.value = "";
      return;
    }
    // Instant local preview - user sees image immediately before server upload
    const localPreview = URL.createObjectURL(file);
    setImagePreview(localPreview);
    try {
      setUploading(true);
      const imageUrl = await uploadEmployeeImage(file);
      if (!imageUrl) throw new Error(t("hr.toastImageNoUrl"));
      setFormData((prev) => ({ ...prev, profileImageUrl: imageUrl }));
      // Replace blob preview with server URL (cache-busted)
      const serverUrl = imageUrl.startsWith("http") ? imageUrl : `${staticURL}${imageUrl}`;
      // Revoke old blob after server succeeds
      setTimeout(() => URL.revokeObjectURL(localPreview), 2000);
      setImagePreview(`${serverUrl}${serverUrl.includes("?") ? "&" : "?"}t=${Date.now()}`);
      toast.success(t("hr.toastImageUploaded"));
    } catch (error) {
      const apiErr = error as { response?: { data?: { detail?: unknown } }; message?: string };
      const msg = (apiErr?.response?.data?.detail as string) || apiErr?.message || t("hr.toastImageUploadFailed");
      toast.error(String(msg));
      /*
        Revert the preview. It was a local object URL that never reached the
        server, and leaving it up showed an image that was not stored — the
        owner would save the form believing the photo was attached, and it would
        be gone. An honest "no image" plus an error beats a silent loss.
      */
      URL.revokeObjectURL(localPreview);
      setImagePreview(null);
      setFormData((prev) => ({ ...prev, profileImageUrl: "" }));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  return { imagePreview, setImagePreview, uploading, handleImageChange };
}
