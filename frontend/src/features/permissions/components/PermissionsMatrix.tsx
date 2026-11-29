import { Search, Shield, Edit3, Power, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { TableCard } from "@/components/shared/TableCard";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { ManagedUser } from "@/types/employee";

type Props = {
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  filteredUsers: ManagedUser[];
  loading: boolean;
  isActionLoading: boolean;
  onEdit: (u: ManagedUser) => void;
  onToggle: (u: ManagedUser) => void;
  onDelete: (id: string | number) => void;
};

export default function PermissionsMatrix({
  searchTerm,
  setSearchTerm,
  filteredUsers,
  loading,
  isActionLoading,
  onEdit,
  onToggle,
  onDelete,
}: Props) {
  const { t } = useTranslation("owner");
  return (
    <TableCard
      title={t("securityHub.permissions.matrixTitle")}
      description={t("securityHub.permissions.matrixDesc")}
      count={filteredUsers.length}
      tools={
        <div className="relative w-full md:w-96 group">
          <Search
            className="absolute end-4 top-1/2 -translate-y-1/2 text-content-secondary group-focus-within:text-accent transition-colors"
            size={18}
          />
          <Input
            placeholder={t("securityHub.permissions.searchPlaceholder")}
            className="h-11 rounded-xl pe-11 bg-raised border-line text-sm font-medium shadow-none focus:border-accent"
            value={searchTerm || ""}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      }
    >
      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-right">
          <thead>
            <tr className="border-b border-line bg-sunken/50">
              <th className="px-6 py-4 text-[11px] font-black text-content-secondary">
                {t("securityHub.permissions.colUser")}
              </th>
              <th className="px-6 py-4 text-[11px] font-black text-content-secondary">
                {t("securityHub.permissions.colUsername")}
              </th>
              <th className="px-6 py-4 text-center text-[11px] font-black text-content-secondary">
                {t("securityHub.permissions.colLevel")}
              </th>
              <th className="px-6 py-4 text-center text-[11px] font-black text-content-secondary">
                {t("securityHub.permissions.colStatus")}
              </th>
              <th className="px-6 py-4 text-center text-[11px] font-black text-content-secondary">
                {t("securityHub.permissions.colActions")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/40">
            {filteredUsers.map((user: any) => (
              <tr key={user.id} className="group transition-all hover:bg-accent-subtle/30">
                <td className="px-8 py-5">
                  <div className="flex items-center gap-4">
                    <div className="w-11 h-11 rounded-2xl bg-accent-soft border border-accent/10 flex items-center justify-center font-black text-accent text-sm shadow-sm transition-transform group-hover:scale-110">
                      {user.fullName?.charAt(0) || "U"}
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-base font-black text-content leading-none group-hover:text-accent transition-colors">
                        {user.fullName}
                      </div>
                      <div className="text-[10px] font-bold text-content-secondary">
                        {t("securityHub.permissions.idPrefix")}: #SEC-{user.id}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-8 py-5 text-sm font-black text-content/80 tabular-nums uppercase tracking-tight">
                  {user.username}
                </td>
                <td className="px-8 py-5 text-center">
                  <Badge
                    variant={
                      user.role === "OWNER"
                        ? "primary"
                        : user.role === "MANAGER"
                          ? "info"
                          : "outline"
                    }
                    className="h-6 px-4 rounded-lg font-black text-[9px] shadow-sm shadow-accent/5"
                  >
                    {user.role}
                  </Badge>
                </td>
                <td className="px-8 py-5 text-center">
                  <Badge
                    variant={user.status === "ACTIVE" ? "success" : "danger"}
                    className="h-6 px-4 font-black text-[9px]"
                  >
                    {user.status === "ACTIVE" ? t("securityHub.permissions.active") : t("securityHub.permissions.suspendedStatus")}
                  </Badge>
                </td>
                <td className="px-8 py-5">
                  <div className="flex items-center justify-center gap-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      disabled={loading}
                      onClick={() => onEdit(user)}
                      className="h-10 w-10 rounded-xl border border-line group-hover:border-accent/20 transition-all shadow-sm"
                      title={t("securityHub.permissions.edit")}
                    >
                      <Edit3 size={18} strokeWidth={2} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => onToggle(user)}
                      disabled={isActionLoading}
                      className={`h-10 w-10 rounded-xl transition-all ${user.status === "ACTIVE" ? "text-content-secondary hover:text-warning hover:bg-warning-soft" : "text-success hover:bg-success-soft"}`}
                      title={
                        user.status === "ACTIVE"
                          ? t("securityHub.permissions.suspend")
                          : t("securityHub.permissions.restore")
                      }
                    >
                      <Power size={18} strokeWidth={2.5} />
                    </Button>
                    {user.role !== "OWNER" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onDelete(user.id)}
                        className="h-10 w-10 rounded-xl text-danger/40 hover:text-danger hover:bg-danger-soft transition-all"
                        title={t("securityHub.permissions.revoke")}
                      >
                        <Trash2 size={18} strokeWidth={2} />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {filteredUsers.length === 0 && (
              <tr>
                <td colSpan={5} className="px-8 py-24 text-center opacity-40">
                  <div className="flex flex-col items-center gap-4">
                    <Shield size={80} strokeWidth={1} className="text-content-secondary" />
                    <h4 className="text-2xl font-black text-content uppercase tracking-tight">
                      {t("securityHub.permissions.emptyTitle")}
                    </h4>
                    <p className="text-sm font-medium">
                      {t("securityHub.permissions.emptyDesc")}
                    </p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </TableCard>
  );
}
