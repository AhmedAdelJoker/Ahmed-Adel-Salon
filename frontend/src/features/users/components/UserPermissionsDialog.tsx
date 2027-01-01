import type { ComponentType } from "react";
import { useMemo } from "react";
import type { UserFormData } from "@/features/users";
import {
  Shield,
  ShieldCheck,
  Check,
  X,
  RefreshCw,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

export interface PermissionPageItem {
  id: string;
  label: string;
  category: string;
  icon?: ComponentType<{ size?: string | number; className?: string }>;
}

export interface UserPermissionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formData: UserFormData;
  permissionPages: PermissionPageItem[];
  getRolePermission: (role: string, pageId: string) => boolean;
  onTogglePermission: (pageId: string) => void;
  onSubmit: () => void;
  isActionLoading: boolean;
  onResetPermissions?: () => void;
}

/** Localized label for each of the four permission states. */
function stateLabel(
  state: boolean | undefined,
  isDefaultAllowed: boolean,
  t: (key: string) => string,
): string {
  if (state === true) return t("usersPanel.stateGranted");
  if (state === false) return t("usersPanel.stateDenied");
  return isDefaultAllowed ? t("usersPanel.stateAuto") : t("usersPanel.stateDefaultOff");
}

export function UserPermissionsDialog({
  open,
  onOpenChange,
  formData,
  permissionPages,
  getRolePermission,
  onTogglePermission,
  onSubmit,
  isActionLoading,
  onResetPermissions,
}: UserPermissionsDialogProps) {
  const { t } = useTranslation("owner");
  const role = formData.role?.toUpperCase();
  const roleLabel = t(`usersPanel.role_${role ?? ""}`, {
    defaultValue: formData.role,
  });

  // Pre-save impact: explicit overrides that differ from the role's defaults.
  const impact = useMemo(() => {
    let grants = 0;
    let revokes = 0;
    let overrides = 0;
    for (const page of permissionPages) {
      const state = formData.permissions[page.id];
      if (state === undefined) continue;
      overrides += 1;
      const allowed = getRolePermission(role, page.id);
      if (state === true && !allowed) grants += 1;
      if (state === false && allowed) revokes += 1;
    }
    return { grants, revokes, overrides };
  }, [formData.permissions, getRolePermission, permissionPages, role]);

  return (
    <>
      {/* Premium Permissions Dialog */}
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="max-w-[950px] p-0 overflow-hidden border-none bg-raised shadow-premium rounded-[3rem]"
        >
          <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-6 px-10 py-10 bg-neutral-900 text-white overflow-hidden dark:bg-black/40">
            <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-accent/10 rounded-full blur-[100px] -mr-[200px] -mt-[200px] pointer-events-none" />
            <div className="relative z-10 flex items-center gap-6">
              <div className="h-16 w-16 rounded-2xl bg-white/10 backdrop-blur-xl border border-white/10 flex items-center justify-center text-accent shadow-2xl">
                <ShieldCheck size={32} />
              </div>
              <div>
                <DialogTitle className="text-2xl font-black tracking-tight text-white dark:text-white">
                  {t("usersPanel.permTitle")}
                </DialogTitle>
                <DialogDescription className="text-sm font-bold text-white/75 mt-1">
                  {t("usersPanel.permDesc", {
                    name: formData.full_name || formData.username,
                  })}
                </DialogDescription>
              </div>
            </div>
            <Badge
              variant="outline"
              className="relative z-10 border-white/20 bg-white/10 text-white backdrop-blur-md px-5 py-2.5 font-black tracking-wide rounded-2xl shadow-inner"
            >
              {roleLabel}
            </Badge>
          </div>

          <div className="p-10 max-h-[65vh] overflow-y-auto bg-raised relative custom-scrollbar">
            {/* Legend — the four states are otherwise icon/colour-only */}
            <div className="mb-8 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-sunken/30 px-4 py-3">
              <span className="text-[10px] font-black text-content-secondary">
                {t("usersPanel.legend")}
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-black text-success">
                <Check size={12} strokeWidth={4} /> {t("usersPanel.stateGranted")}
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-black text-danger">
                <X size={12} strokeWidth={4} /> {t("usersPanel.stateDenied")}
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-black text-accent">
                <Zap size={12} fill="currentColor" /> {t("usersPanel.stateAuto")}
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-black text-content-secondary">
                <span className="h-3 w-3 rounded-full border-2 border-dashed border-line" />{" "}
                {t("usersPanel.stateDefaultOff")}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-12">
              {["نظام", "تشغيل", "مالية", "إدارة", "تقارير", "لوحات"].map(
                (cat) => {
                  const pages = permissionPages.filter(
                    (p) => p.category === cat,
                  );
                  if (pages.length === 0) return null;
                  return (
                    <div key={cat} className="space-y-6">
                      <div className="flex items-center gap-4 border-b border-line/40 pb-4">
                        <div className="h-2 w-8 rounded-full bg-accent shadow-lg shadow-accent/20" />
                        <h4 className="text-[11px] font-black uppercase tracking-[0.4em] text-content-secondary">
                          {cat}
                        </h4>
                      </div>
                      <div className="grid gap-3">
                        {pages.map((page) => {
                          const state = formData.permissions[page.id];
                          const Icon = page.icon || Shield;
                          const role = formData.role?.toUpperCase();
                          const isDefaultAllowed =
                            getRolePermission(role, page.id);
                          const label = stateLabel(state, isDefaultAllowed, t);

                          return (
                            <button
                              key={page.id}
                              type="button"
                              onClick={() => onTogglePermission(page.id)}
                              aria-label={`${page.label} — ${label}`}
                              aria-pressed={state === true ? true : state === false ? false : undefined}
                              title={`${page.label} — المسار: ${page.id}`}
                              className={cn(
                                "w-full flex items-center justify-between p-4 rounded-2xl border-2 transition-all duration-300 text-right group",
                                state === true
                                  ? "bg-success-bg border-success-line shadow-soft"
                                  : state === false
                                    ? "bg-danger-bg border-danger-line shadow-soft"
                                    : isDefaultAllowed
                                      ? "bg-accent/5 border-accent/10 border-dashed"
                                      : "bg-sunken/40 border-transparent hover:border-line hover:bg-sunken",
                              )}
                            >
                              <div className="flex items-center gap-4 min-w-0">
                                <div
                                  className={cn(
                                    "h-11 w-11 rounded-xl flex items-center justify-center transition-all duration-500 shadow-sm shrink-0",
                                    state === true
                                      ? "text-success bg-white border border-success-line scale-110"
                                      : state === false
                                        ? "text-danger bg-white border border-danger-line scale-110"
                                        : isDefaultAllowed
                                          ? "text-accent bg-white border border-accent/20"
                                          : "text-content-secondary bg-white border border-line group-hover:scale-105",
                                  )}
                                >
                                  <Icon size={20} />
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span
                                    className={cn(
                                      "text-sm font-black transition-colors leading-tight truncate",
                                      state !== undefined
                                        ? "text-content"
                                        : isDefaultAllowed
                                          ? "text-accent"
                                          : "text-content-secondary group-hover:text-content",
                                    )}
                                  >
                                    {page.label}
                                  </span>
                              </div>
                              </div>
                              <div className="ps-2">
                                {state === true ? (
                                  <div className="h-7 w-7 rounded-full bg-success flex items-center justify-center text-white shadow-lg shadow-success/30 animate-in zoom-in-50 duration-500">
                                    <Check size={14} strokeWidth={4} />
                                  </div>
                                ) : state === false ? (
                                  <div className="h-7 w-7 rounded-full bg-danger flex items-center justify-center text-white shadow-lg shadow-danger/30 animate-in zoom-in-50 duration-500">
                                    <X size={14} strokeWidth={4} />
                                  </div>
                                ) : isDefaultAllowed ? (
                                  <div className="flex flex-col items-center gap-1">
                                    <div className="h-7 w-7 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                                      <Zap size={14} fill="currentColor" />
                                    </div>
                                    <span className="text-[8px] font-black text-accent/60 uppercase tracking-tighter">
                                      {t("usersPanel.stateAuto")}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="h-7 w-7 rounded-full border-2 border-dashed border-line group-hover:border-accent/40 group-hover:bg-accent/5 transition-all" />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                },
              )}
            </div>
          </div>

          <DialogFooter className="px-10 py-8 bg-sunken/30 border-t border-line/40 gap-4 flex-row justify-end flex-wrap">
            <div className="ms-auto flex flex-col items-start gap-1 text-[10px] font-bold text-content-secondary">
              <span>
                {t("usersPanel.impactOverrides")}: <b className="tabular-nums text-content">{impact.overrides}</b> · {t("usersPanel.impactGrants")}:{" "}
                <b className="tabular-nums text-success">{impact.grants}</b> · {t("usersPanel.impactRevokes")}:{" "}
                <b className="tabular-nums text-danger">{impact.revokes}</b>
              </span>
              {onResetPermissions && (
                <button
                  type="button"
                  onClick={onResetPermissions}
                  className="text-[10px] font-black text-accent underline underline-offset-2 hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {t("usersPanel.resetDefaults")}
                </button>
              )}
            </div>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-xl h-12 px-8 font-black text-content-secondary hover:text-content transition-all"
            >
              {t("usersPanel.permCancel")}
            </Button>
            <Button
              onClick={onSubmit}
              disabled={isActionLoading}
              className="rounded-xl h-12 px-12 bg-neutral-900 text-white hover:scale-[1.02] font-black shadow-2xl transition-all flex items-center gap-3 dark:bg-black/40"
            >
              {isActionLoading ? (
                <RefreshCw className="animate-spin" size={18} />
              ) : (
                <ShieldCheck size={20} />
              )}
              <span>{t("usersPanel.permSave")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
