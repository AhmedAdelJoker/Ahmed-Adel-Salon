import type { Dispatch, SetStateAction } from "react";
import type { UsersViewUser } from "@/features/users";
import { Fingerprint, Lock, User as UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

export interface UserFormData {
  username: string;
  password: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
  permissions: Record<string, boolean>;
}

export interface UserFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingUser: UsersViewUser | null;
  formData: UserFormData;
  setFormData: Dispatch<SetStateAction<UserFormData>>;
  onSubmit: () => void;
  isActionLoading: boolean;
}

export function UserFormModal({
  open,
  onOpenChange,
  editingUser,
  formData,
  setFormData,
  onSubmit,
  isActionLoading,
}: UserFormModalProps) {
  const { t } = useTranslation("owner");
  return (
    <>
      {/* Premium Modal: Edit/Add User */}
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="max-w-[600px] p-0 overflow-hidden border-none bg-raised shadow-premium rounded-[2.5rem]"
        >
          <div className="relative px-10 py-8 border-b border-line/40 bg-neutral-900 text-white overflow-hidden dark:bg-black/40">
            <div className="absolute top-0 right-0 w-full h-full bg-accent/10 blur-[100px] pointer-events-none" />
            <div className="relative z-10 flex items-center gap-6">
              <div className="h-16 w-16 rounded-2xl bg-white/10 backdrop-blur-xl border border-white/10 flex items-center justify-center text-accent shadow-2xl">
                <UserIcon size={32} />
              </div>
              <div>
                <DialogTitle className="text-2xl font-black tracking-tight text-white dark:text-white">
                  {editingUser ? t("usersPanel.formEditTitle") : t("usersPanel.formNewTitle")}
                </DialogTitle>
                <p className="text-xs text-white/50 mt-1 font-bold">
                  {t("usersPanel.formSubtitle")}
                </p>
              </div>
            </div>
          </div>

          <div className="p-10 space-y-8 bg-raised">
            <div className="grid grid-cols-2 gap-6">
              <div className="space-y-2.5">
                <label className="text-[10px] font-black text-content-secondary me-2">
                  {t("usersPanel.usernameLabel")}
                </label>
                <div className="relative group">
                  <Fingerprint
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary group-focus-within:text-accent transition-colors"
                    size={16}
                  />
                  <Input
                    value={formData.username}
                    onChange={(e) =>
                      setFormData({ ...formData, username: e.target.value })
                    }
                    className="h-12 ps-4 pe-12 rounded-xl bg-sunken border-line focus:bg-white focus:border-accent font-black shadow-sm"
                    dir="ltr"
                  />
                </div>
              </div>
              <div className="space-y-2.5">
                <label className="text-[10px] font-black text-content-secondary me-2">
                  {t("usersPanel.passwordLabel")}
                </label>
                <div className="relative group">
                  <Lock
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary group-focus-within:text-accent transition-colors"
                    size={16}
                  />
                  <Input
                    type="password"
                    value={formData.password}
                    onChange={(e) =>
                      setFormData({ ...formData, password: e.target.value })
                    }
                    className="h-12 ps-4 pe-12 rounded-xl bg-sunken border-line focus:bg-white focus:border-accent font-black shadow-sm"
                    placeholder={
                      editingUser
                        ? t("usersPanel.passwordPlaceholderKeep")
                        : "••••••••"
                    }
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="text-[10px] font-black text-content-secondary me-2">
                {t("usersPanel.fullNameLabel")}
              </label>
              <div className="relative group">
                <UserIcon
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary group-focus-within:text-accent transition-colors"
                  size={16}
                />
                <Input
                  value={formData.full_name}
                  onChange={(e) =>
                    setFormData({ ...formData, full_name: e.target.value })
                  }
                  placeholder={t("usersPanel.fullNamePlaceholder")}
                  className="h-12 ps-4 pe-12 rounded-xl bg-sunken border-line focus:bg-white focus:border-accent font-black shadow-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div className="space-y-2.5">
                <label className="text-[10px] font-black text-content-secondary me-2">
                  {t("usersPanel.roleLabel")}
                </label>
                <select
                  value={formData.role}
                  onChange={(e) =>
                    setFormData({ ...formData, role: e.target.value })
                  }
                  className="premium-native-select w-full h-12 bg-sunken border border-line rounded-xl px-5 text-sm font-black focus:border-accent focus:bg-white outline-none appearance-none text-right cursor-pointer shadow-sm transition-all"
                >
                  <option value="OWNER">{t("usersPanel.role_OWNER")}</option>
                  <option value="ADMIN">{t("usersPanel.role_ADMIN")}</option>
                  <option value="MANAGER">{t("usersPanel.role_MANAGER")}</option>
                  <option value="CASHIER">{t("usersPanel.role_CASHIER")}</option>
                  <option value="ACCOUNTANT">{t("usersPanel.role_ACCOUNTANT")}</option>
                  <option value="BARBER">{t("usersPanel.role_BARBER")}</option>
                </select>
              </div>
              <div className="space-y-2.5">
                <label className="text-[10px] font-black text-content-secondary me-2">
                  {t("usersPanel.accessStatus")}
                </label>
                <div className="h-12 flex items-center justify-between px-5 border border-line rounded-xl bg-sunken shadow-sm">
                  <span
                    className={cn(
                      "text-xs font-black uppercase tracking-tighter",
                      formData.is_active ? "text-success" : "text-danger",
                    )}
                  >
                    {formData.is_active ? t("usersPanel.activeNow") : t("usersPanel.inactiveNow")}
                  </span>
                  <Switch
                    checked={formData.is_active}
                    onCheckedChange={(val) =>
                      setFormData({ ...formData, is_active: val })
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="px-10 py-6 bg-sunken/30 border-t border-line/40 gap-3 flex-row justify-end">
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-xl h-11 px-8 font-black text-content-secondary hover:text-content transition-all"
            >
              {t("usersPanel.cancel")}
            </Button>
            <Button
              onClick={onSubmit}
              disabled={isActionLoading}
              className="rounded-xl h-11 px-10 bg-accent text-white hover:scale-[1.02] font-black shadow-lg shadow-accent/20 transition-all"
            >
              {isActionLoading ? t("usersPanel.saving") : t("usersPanel.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
