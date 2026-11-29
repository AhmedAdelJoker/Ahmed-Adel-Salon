import { Shield, User, Phone, Lock, Award, Save } from "lucide-react";
import { useTranslation } from "react-i18next";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PermissionsFormData } from "@/features/permissions/hooks/usePermissions";
import type { ManagedUser } from "@/types/employee";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editingUser: ManagedUser | null;
  formData: PermissionsFormData;
  setFormData: React.Dispatch<React.SetStateAction<PermissionsFormData>>;
  isActionLoading: boolean;
  loading: boolean;
  onSubmit: () => void;
};

export default function PermissionsModal({
  open,
  onOpenChange,
  editingUser,
  formData,
  setFormData,
  isActionLoading,
  loading,
  onSubmit,
}: Props) {
  const { t } = useTranslation("owner");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl rounded-[32px] border-line bg-raised p-0 shadow-premium overflow-hidden"
      >
        <DialogHeader className="relative p-10 pb-6 bg-neutral-900 text-white overflow-hidden dark:bg-black/40">
          <div className="absolute top-0 right-0 w-64 h-64 bg-accent/5 rounded-full blur-[80px] -mr-32 -mt-32" />
          <div className="relative z-10 space-y-2">
            <DialogTitle className="text-3xl font-black text-white uppercase tracking-tight flex items-center gap-4 leading-none">
              <div className="w-12 h-12 bg-accent rounded-xl flex items-center justify-center text-white shadow-lg">
                <Shield size={24} />
              </div>
              {editingUser ? t("securityHub.permissions.modalEditTitle") : t("securityHub.permissions.modalCreateTitle")}
            </DialogTitle>
            <DialogDescription className="text-sm font-medium text-white/50">
              {t("securityHub.permissions.modalDesc")}
            </DialogDescription>
          </div>
        </DialogHeader>
        <div className="p-10 space-y-8 flex-1 overflow-y-auto custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-3">
              <label className="text-[10px] font-black text-content-secondary ms-1">
                {t("securityHub.permissions.fullName")}
              </label>
              <div className="relative group">
                <User
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary opacity-50 group-focus-within:text-accent transition-all"
                  size={18}
                />
                <Input
                  className="h-14 rounded-xl pe-12 font-bold bg-sunken border-line text-content focus:bg-white text-base"
                  value={formData.fullName || ""}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                  placeholder={t("securityHub.permissions.fullNamePh")}
                />
              </div>
            </div>
            <div className="space-y-3">
              <label className="text-[10px] font-black text-content-secondary ms-1">
                {t("securityHub.permissions.phone")}
              </label>
              <div className="relative group">
                <Phone
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary opacity-50 group-focus-within:text-accent transition-all"
                  size={18}
                />
                <Input
                  className="h-14 rounded-xl pe-12 font-black bg-sunken border-line text-content focus:bg-white text-lg tabular-nums"
                  dir="ltr"
                  value={formData.phone || ""}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="01xxxxxxxxx"
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-3">
              <label className="text-[10px] font-black text-content-secondary ms-1">
                {t("securityHub.permissions.username")}
              </label>
              <div className="relative group">
                <Lock
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary opacity-50 group-focus-within:text-accent transition-all"
                  size={18}
                />
                <Input
                  className="h-14 rounded-xl pe-12 font-black bg-sunken border-line text-content focus:bg-white text-base uppercase"
                  dir="ltr"
                  value={formData.username || ""}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-3">
              <label className="text-[10px] font-black text-content-secondary ms-1">
                {t("securityHub.permissions.password")}
              </label>
              <div className="relative group">
                <Shield
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary opacity-50 group-focus-within:text-accent transition-all"
                  size={18}
                />
                <Input
                  type="password"
                  placeholder={editingUser ? t("securityHub.permissions.passwordEditPh") : t("securityHub.permissions.passwordCreatePh")}
                  className="h-14 rounded-xl pe-12 font-black bg-sunken border-line text-content focus:bg-white text-lg tracking-tighter"
                  value={formData.password || ""}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-3">
              <label className="text-[10px] font-black text-content-secondary ms-1">
                {t("securityHub.permissions.role")}
              </label>
              <Select
                value={formData.role || ""}
                onValueChange={(val) => setFormData({ ...formData, role: val })}
              >
                <SelectTrigger className="h-14 rounded-xl bg-sunken border-line font-black text-xs uppercase focus:bg-white">
                  <SelectValue placeholder={t("securityHub.permissions.rolePlaceholder")} />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-line bg-raised shadow-premium">
                  <SelectItem value="BARBER" className="font-bold">
                    {t("securityHub.permissions.roleBarber")}
                  </SelectItem>
                  <SelectItem value="CASHIER" className="font-bold">
                    {t("securityHub.permissions.roleCashier")}
                  </SelectItem>
                  <SelectItem value="MANAGER" className="font-bold">
                    {t("securityHub.permissions.roleManager")}
                  </SelectItem>
                  {formData.role === "OWNER" && (
                    <SelectItem value="OWNER" className="font-black text-accent">
                      {t("securityHub.permissions.roleOwner")}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-3">
              <label className="text-[10px] font-black text-content-secondary ms-1">
                {t("securityHub.permissions.specialty")}
              </label>
              <div className="relative group">
                <Award
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary opacity-50 group-focus-within:text-accent transition-all"
                  size={18}
                />
                <Input
                  className="h-14 rounded-xl pe-12 font-bold bg-sunken border-line text-content focus:bg-white text-base"
                  value={formData.specialty || ""}
                  onChange={(e) => setFormData({ ...formData, specialty: e.target.value })}
                  placeholder={t("securityHub.permissions.specialtyPh")}
                />
              </div>
            </div>
          </div>
        </div>
        <DialogFooter className="p-10 pt-6 border-t border-line bg-sunken/10 flex gap-4">
          <Button
            variant="secondary"
            disabled={loading}
            onClick={() => onOpenChange(false)}
            className="flex-1 rounded-xl font-black h-14"
          >
            {t("securityHub.permissions.cancel")}
          </Button>
          <Button
            disabled={isActionLoading}
            onClick={onSubmit}
            variant="primary"
            className="flex-[2] rounded-xl font-black text-lg h-14 shadow-lg shadow-accent/20"
          >
            <Save size={20} className="ms-2" />
            {editingUser ? t("securityHub.permissions.saveEdit") : t("securityHub.permissions.saveCreate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
