import { ShieldAlert } from "lucide-react";
// Auto-retry after saving credentials; no success toast needed.
import { useTranslation } from "react-i18next";
import { usePOS } from "@/pages/cashier/POS/POSContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const ManagerApprovalModal = () => {
  const { t } = useTranslation("pos");
  const {
    showApprovalModal,
    setShowApprovalModal,
    discountAllowance,
    discount,
    approverUsername,
    setApproverUsername,
    approverPassword,
    setApproverPassword,
  } = usePOS();

  const discountBreach =
    Boolean(discountAllowance) && Number(discount) > discountAllowance.allowed;

  return (
    <Dialog open={showApprovalModal} onOpenChange={setShowApprovalModal}>
      <DialogContent className="max-w-md rounded-[2rem]">
        <DialogHeader>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-warning text-warning">
            <ShieldAlert size={24} />
          </div>
          <DialogTitle className="text-center text-xl font-black">
            {discountBreach ? t("approval.title") : t("approval.high_total_title")}
          </DialogTitle>
          <DialogDescription className="text-center text-xs font-bold leading-relaxed text-content-secondary">
            {discountBreach
              ? t("approval.description", {
                  label: discountAllowance?.label ?? t("approval.limit_fallback"),
                })
              : t("approval.high_total_description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-content-secondary">
              {t("approval.manager_username")}
            </span>
            <Input
              value={approverUsername}
              onChange={(event) => setApproverUsername(event.target.value)}
              autoComplete="username"
              className="h-11 rounded-xl"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-content-secondary">
              {t("approval.manager_password")}
            </span>
            <Input
              type="password"
              value={approverPassword}
              onChange={(event) => setApproverPassword(event.target.value)}
              autoComplete="current-password"
              className="h-11 rounded-xl"
            />
          </label>
        </div>

        <DialogFooter>
          <Button
            onClick={() => {
              setShowApprovalModal(false);
              if (discountBreach) {
                // discount-cap case still needs the cashier to reduce discount.
                return;
              }
              // retry automatically now that manager credentials are stored.
              window.dispatchEvent(new Event("pos:approval-saved"));
            }}
            className="h-11 w-full rounded-xl font-black"
          >
            {discountBreach
              ? t("approval.retry_button")
              : t("approval.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ManagerApprovalModal;
