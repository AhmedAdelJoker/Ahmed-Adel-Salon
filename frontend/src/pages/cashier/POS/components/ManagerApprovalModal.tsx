import { useState } from "react";
import { ShieldAlert } from "lucide-react";
// Auto-retry after the approval token is minted; no success toast needed.
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { usePOS } from "@/pages/cashier/POS/POSContext";
import { managerApprovalService } from "@/services/managerApprovalService";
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
    setApprovalToken,
    approvalBinding,
  } = usePOS();
  // The password lives only in this dialog's local state, long enough to
  // exchange it for a purpose-bound token. POS state and the checkout
  // payload carry the token, never the credential.
  const [approverPassword, setApproverPassword] = useState("");
  const [issuing, setIssuing] = useState(false);

  const discountBreach =
    Boolean(discountAllowance) && Number(discount) > discountAllowance.allowed;

  const handleConfirm = async () => {
    if (discountBreach) {
      // Discount-cap case still needs the cashier to reduce the discount;
      // a manager token does not raise the cashier's allowance.
      setShowApprovalModal(false);
      return;
    }
    if (!approverUsername.trim() || !approverPassword) {
      toast.error(t("approval.credentials_required"));
      return;
    }
    try {
      setIssuing(true);
      const approval = await managerApprovalService.issue(
        approverUsername,
        approverPassword,
        "invoice_create",
        // Pins the token to the sale being retried: it cannot authorise a
        // different sale within its five-minute window.
        approvalBinding || undefined,
      );
      setApprovalToken(approval.approval_token);
      setApproverPassword("");
      setShowApprovalModal(false);
      // Retry the same sale now that the token is in POS state.
      window.dispatchEvent(new Event("pos:approval-saved"));
    } catch {
      setApproverPassword("");
      toast.error(t("approval.issue_failed"));
    } finally {
      setIssuing(false);
    }
  };

  return (
    <Dialog open={showApprovalModal} onOpenChange={setShowApprovalModal}>
      <DialogContent className="max-w-md rounded-[2rem]">
        <DialogHeader>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-warning/15 text-warning">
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

        {!discountBreach && (
          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-content-secondary">
                {t("approval.manager_username")}
              </span>
              <Input
                value={approverUsername}
                onChange={(event) => setApproverUsername(event.target.value)}
                autoComplete="username"
                disabled={issuing}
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
                disabled={issuing}
                className="h-11 rounded-xl"
              />
            </label>
          </div>
        )}

        <DialogFooter>
          <Button
            onClick={() => void handleConfirm()}
            disabled={issuing}
            className="h-11 w-full rounded-xl font-black"
          >
            {discountBreach
              ? t("approval.retry_button")
              : issuing
                ? t("approval.issuing")
                : t("approval.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ManagerApprovalModal;
