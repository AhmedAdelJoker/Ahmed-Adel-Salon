/**
 * Active/archive switch shared by both customer surfaces.
 *
 * The two pages used to be unrelated routes with different headers; the
 * segment makes the relationship explicit and keeps the same control in the
 * same place on both.
 */
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";
import { useAuth } from "@/context/AuthContext";
import { hasRoleAccess } from "@/lib/access/roles";

const TABS = [
  { key: "active", to: "/customers" },
  { key: "archived", to: "/owner/customers/archive" },
] as const;

export default function CustomerScopeTabs({
  scope,
}: {
  scope: "active" | "archived";
}) {
  const navigate = useNavigate();
  const { t } = useTranslation("customers");
  const { user } = useAuth();
  // Same set as the archive route: a cashier gets one scope, not a dead link.
  // Normalized through roles.ts so aliases/case variants (SUPER_ADMIN, OWNER)
  // do not lose the control (CUST-17).
  if (!hasRoleAccess(user, ["OWNER", "ADMIN", "MANAGER", "ACCOUNTANT"])) {
    return null;
  }
  return (
    <div className="inline-flex rounded-xl border border-line bg-sunken p-1">
      {TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-pressed={scope === tab.key}
          onClick={() => {
            if (scope !== tab.key) navigate(tab.to);
          }}
          className={cn(
            "rounded-lg px-3 py-1.5 text-[11px] font-black transition-all",
            scope === tab.key
              ? "bg-accent text-white shadow-sm"
              : "text-content-secondary hover:text-content",
          )}
        >
          {t(`scope.${tab.key}`)}
        </button>
      ))}
    </div>
  );
}
