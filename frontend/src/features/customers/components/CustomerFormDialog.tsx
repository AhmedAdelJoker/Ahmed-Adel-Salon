/** Customers CustomerFormDialog (moved from Customers page, no logic changes). */
import { Button } from "@/components/ui";
import { Input } from "@/components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import {
  PHONE_MAX_LENGTH,
  isValidPhone,
  sanitizePhoneInput,
} from "@/features/customers/utils/customer";

export default function CustomerFormDialog({
  open,
  onOpenChange,
  editing,
  form,
  setForm,
  loading,
  isSaving,
  onSubmit,
  onClose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: any;
  form: any;
  setForm: Dispatch<SetStateAction<any>>;
  loading: boolean;
  isSaving: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("customers");
  const phoneInvalid =
    String(form.phone || "").trim().length > 0 && !isValidPhone(form.phone);
  const secondPhoneInvalid =
    String(form.phone2 || "").trim().length > 0 && !isValidPhone(form.phone2);
  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? t("form.editTitle") : t("form.createTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("form.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="custom-scrollbar flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6 space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="customer-form-name"
                className="text-xs font-bold text-slate-500"
              >
                {t("form.nameLabel")} <span className="text-red-500">{t("form.nameRequired")}</span>
              </label>
              <Input
                id="customer-form-name"
                value={form.name || ""}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    name: event.target.value,
                  }))
                }
                placeholder={t("form.namePlaceholder")}
                className="h-12 text-lg"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <label
                htmlFor="customer-form-phone"
                className="text-xs font-bold text-slate-500"
              >
                {t("form.phoneLabel")} <span className="text-red-500">{t("form.nameRequired")}</span>
              </label>
              <Input
                id="customer-form-phone"
                value={form.phone || ""}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    phone: sanitizePhoneInput(event.target.value),
                  }))
                }
                placeholder="010XXXXXXXX"
                dir="ltr"
                type="tel"
                className="h-12 text-lg"
                inputMode="tel"
                maxLength={PHONE_MAX_LENGTH}
                aria-invalid={phoneInvalid}
                aria-describedby={phoneInvalid ? "customer-form-phone-error" : undefined}
              />
              {phoneInvalid && (
                <p
                  id="customer-form-phone-error"
                  className="text-[11px] font-bold text-red-500"
                >
                  {t("form.phoneInvalid")}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label
                htmlFor="customer-form-second-phone"
                className="text-xs font-bold text-slate-500 flex items-center gap-1"
              >
                {t("form.secondPhoneLabel")}
              </label>
              <Input
                id="customer-form-second-phone"
                value={form.phone2 || ""}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    phone2: sanitizePhoneInput(event.target.value),
                  }))
                }
                placeholder="010XXXXXXXX"
                dir="ltr"
                type="tel"
                className="h-12 text-lg"
                inputMode="tel"
                maxLength={PHONE_MAX_LENGTH}
                aria-invalid={secondPhoneInvalid}
                aria-describedby={
                  secondPhoneInvalid ? "customer-form-second-phone-error" : undefined
                }
              />
              {secondPhoneInvalid && (
                <p
                  id="customer-form-second-phone-error"
                  className="text-[11px] font-bold text-red-500"
                >
                  {t("form.phoneInvalid")}
                </p>
              )}
            </div>
          </div>
          <DialogFooter className="gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={onClose}
              disabled={isSaving}
              aria-label={t("form.cancel")}
            >
              {t("form.cancel")}
            </Button>
            <Button
              className="flex-1"
              disabled={loading}
              onClick={onSubmit}
              loading={isSaving}
              aria-label={editing ? t("form.saveEdit") : t("form.create")}
            >
              {editing ? t("form.saveEdit") : t("form.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}