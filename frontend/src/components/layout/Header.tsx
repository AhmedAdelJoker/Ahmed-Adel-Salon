import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import {
  Bell,
  ChevronDown,
  Command,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Keyboard,
  Search,
  Sun,
  User,
  Wallet,
  Clock as ClockIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { usePreferences } from "@/context/PreferencesContext";
import { useSalon } from "@/context/SalonContext";
import api, { staticURL } from "@/services/api";
import { formatCurrency } from "@/lib/core/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getHomePath, normalizeRole, roleTranslationKey } from "@/lib/access/roles";
import { useIntlLocale } from "@/hooks/useAppLocale";
import LanguageSwitcher from "@/components/shared/LanguageSwitcher";

/**
 * Isolated minute clock. Ticking here re-renders only this span, not the whole
 * Header (menus, avatar, framer-motion subtrees) every second.
 */
function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  const locale = useIntlLocale();

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <span className="text-[13px] font-black text-content tabular-nums tracking-tight">
      {now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
    </span>
  );
}

export default function Header({
  title = "Salon Pro",
  subtitle = "Premium Management Suite",
  onOpenSidebar = () => {},
}) {
  const navigate = useNavigate();
  const { t } = useTranslation("common");
  const { user, logout, loading } = useAuth();
  const { preferences, toggleTheme } = usePreferences();
  const { valutBalance, vaultCashBalance } = useSalon();

  const isDark = preferences?.theme !== "light";
  const role = normalizeRole(user?.role);
  const roleLabel = t(roleTranslationKey(user?.role));
  const displayName = user?.full_name || user?.username || t("role.user");

  const [avatarFailed, setAvatarFailed] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    if (role !== "OWNER" && role !== "ADMIN") return;
    let alive = true;
    const load = async () => {
      try {
        const res = await api.get("/owner/alerts", { params: { limit: 1 } });
        const total = Number(res.data?.counts?.total ?? 0);
        if (alive) setAlertCount(Number.isFinite(total) ? total : 0);
      } catch {
        if (alive) setAlertCount(0);
      }
    };
    void load();
    const id = window.setInterval(load, 60000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [role]);

  const getAvatarUrl = (): string | null => {
    const profileImage = user?.profile_image_url as string | undefined;
    if (!profileImage) return null;
    if (profileImage.startsWith("http")) return profileImage;
    return `${staticURL}${profileImage}`;
  };

  const getInitials = () => {
    const name = displayName;
    return name
      .split(" ")
      .map((part) => part[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const openCommandPalette = () => {
    window.dispatchEvent(new CustomEvent("open-command-palette"));
  };

  return (
    <header
      className="relative z-50 flex min-h-16 w-full min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line/5 bg-bg-card/40 px-3 py-3 sm:min-h-20 sm:px-6 lg:flex-nowrap lg:px-8"
    >
      {/* Decorative Top Glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 h-[1px] w-1/2 bg-gradient-to-r from-transparent via-accent/30 to-transparent" />

      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6">
        <button
          onClick={onOpenSidebar}
          aria-label={t("open_sidebar")}
          className="focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 border border-line/50 text-content-secondary hover:text-accent hover:border-accent/40 lg:hidden transition-all"
        >
          <Menu size={20} />
        </button>

        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex min-w-0 flex-col"
        >
          <h1 className="text-[14px] font-black tracking-normal text-content leading-tight drop-shadow-sm sm:text-[15px]">
            {title}
          </h1>
          {subtitle && (
            <div className="mt-1 flex min-w-0 items-start gap-2">
              <div className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent/60" />
              <p className="text-[9px] font-black uppercase tracking-normal text-accent/70">
                {subtitle}
              </p>
            </div>
          )}
        </motion.div>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-4 lg:flex-none lg:gap-6">
        <button
          onClick={() => window.dispatchEvent(new CustomEvent("open-shortcuts-help"))}
          aria-label={t("shortcuts.title")}
          title={`${t("shortcuts.title")} (?)`}
          className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/5 border border-line/40 text-content-secondary hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all"
        >
          <Keyboard size={18} />
        </button>
        {/* Search Command Button (full on desktop, icon-only on smaller screens) */}
        <button
          onClick={openCommandPalette}
          aria-label={t("open_search")}
          className="focus-ring flex h-11 w-11 items-center justify-center rounded-2xl bg-white/5 border border-line/40 text-content-secondary hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all lg:hidden"
        >
          <Search size={18} />
        </button>
        <button
          onClick={openCommandPalette}
          aria-label={t("open_search")}
          className="focus-ring hidden lg:flex items-center gap-3 px-4 py-2 rounded-2xl bg-white/5 border border-line/40 text-content-secondary/60 hover:text-content hover:border-accent/50 hover:bg-accent/5 transition-all group shadow-sm"
        >
          <Search
            size={14}
            className="group-hover:text-accent group-hover:scale-110 transition-all"
          />
          <span className="text-[11px] font-black">
            {t("smart_search")}
          </span>
          <div className="flex items-center gap-1 rounded-lg border border-line/50 bg-bg-main/50 px-2 py-0.5 text-[9px] font-black text-content-secondary/80 group-hover:text-accent transition-colors">
            <Command size={9} /> K
          </div>
        </button>

        {/* Real-time Status Widgets */}
        <div className="hidden xl:flex min-w-0 items-center gap-4">
          <div className="flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-bg-soft/40 border border-line/30 shadow-inner group">
            <div className="relative">
              <div className="absolute inset-0 bg-accent/20 blur-sm rounded-full animate-pulse" />
              <ClockIcon size={14} className="relative text-accent" />
            </div>
            <LiveClock />
          </div>

          {(role === "OWNER" ||
            role === "CASHIER" ||
            role === "ADMIN" ||
            role === "ACCOUNTANT") && (
            <button
              type="button"
              onClick={() => navigate("/owner/cashbox")}
              title={t("vault_hint")}
              className="flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-accent/5 border border-accent/20 shadow-sm group hover:bg-accent/10 transition-all cursor-pointer"
            >
              <div className="h-8 w-8 flex items-center justify-center rounded-xl bg-accent/10 text-accent border border-accent/20">
                <Wallet size={16} />
              </div>
              <div className="flex min-w-[72px] flex-col gap-0.5">
                <span className="text-[9px] font-black text-accent/60">
                  {t("vault")}
                </span>
                <span className="text-[14px] font-black text-content tabular-nums drop-shadow-sm">
                  {formatCurrency(valutBalance)}
                </span>
                <span className="text-[9px] font-bold text-content-secondary hidden xl:block">
                  {t("cash")} {formatCurrency(vaultCashBalance)}
                </span>
              </div>
            </button>
          )}
        </div>

        <div className="h-8 w-[1px] bg-border/40 mx-2 hidden sm:block" />

        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          {(role === "OWNER" || role === "ADMIN") && (
            <button
              type="button"
              onClick={() => navigate("/owner/alerts")}
              aria-label={t("notifications", { defaultValue: "Notifications" })}
              className="focus-ring relative flex h-11 w-11 items-center justify-center rounded-2xl bg-white/5 border border-line/40 text-content-secondary hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all"
            >
              <Bell size={18} strokeWidth={2.5} />
              {alertCount > 0 && (
                <span className="absolute -top-1 -right-1 inline-flex min-w-[20px] h-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-black text-white shadow-sm">
                  {alertCount > 99 ? "99+" : alertCount}
                </span>
              )}
            </button>
          )}
          <div className="hidden sm:block">
            <LanguageSwitcher />
          </div>
          <button
            onClick={toggleTheme}
            aria-label={t(isDark ? "switch_light" : "switch_dark")}
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-2xl bg-white/5 border border-line/40 text-content-secondary hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all"
          >
            {isDark ? (
              <Sun size={18} strokeWidth={2.5} />
            ) : (
              <Moon size={18} strokeWidth={2.5} />
            )}
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label={t("user_menu")}
                aria-haspopup="menu"
                className="flex min-w-0 items-center gap-2 rounded-2xl border border-transparent p-1.5 transition-all hover:border-line/40 hover:bg-white/5 sm:gap-4 sm:ps-4 group">
                <div className="relative">
                  <div className="absolute inset-0 rounded-xl bg-accent/20 blur-sm opacity-0 group-hover:opacity-100 transition-opacity" />
                  <div className="relative h-10 w-10 overflow-hidden rounded-xl bg-gradient-to-br from-bg-raised to-bg-sunken text-accent font-black border border-accent/30 shadow-md">
                    {getAvatarUrl() && !avatarFailed ? (
                      <img
                        src={getAvatarUrl() ?? ""}
                        alt={displayName}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                        // Same reason as the sidebar: a stored path can name a
                        // file that no longer exists, and an <img> with no
                        // onError renders a broken placeholder forever. See
                        // EmployeeAvatar, which has handled it since it was
                        // written.
                        onError={() => setAvatarFailed(true)}
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-xs">
                        {getInitials()}
                      </span>
                    )}
                  </div>
                  <div className="absolute -bottom-1 -end-1 h-3.5 w-3.5 rounded-full border-2 border-bg-raised bg-success" />
                </div>
                <div className="hidden min-w-0 max-w-36 flex-col items-start text-start sm:flex lg:max-w-44">
                  <span className="max-w-full truncate text-[13px] font-black text-content leading-tight group-hover:text-accent transition-colors" title={displayName}>
                    {displayName}
                  </span>
                  <span className="max-w-full truncate text-[10px] font-bold text-accent/60 uppercase tracking-normal mt-0.5">
                    {roleLabel}
                  </span>
                </div>
                <ChevronDown
                  size={16}
                  className="text-content-secondary/40 group-hover:text-accent transition-all"
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 p-3 bg-bg-card/95 backdrop-blur-2xl border-accent/20 shadow-2xl rounded-2xl animate-in fade-in zoom-in-95 duration-200"
            >
              <DropdownMenuLabel className="px-3 pb-3 pt-1">
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-black text-content tracking-tight">
                    {displayName}
                  </span>
                  <div className="inline-flex w-fit items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent/10 border border-accent/20">
                    <div className="h-1 w-1 rounded-full bg-accent" />
                    <span className="text-[9px] font-black text-accent">
                      {user?.email || roleLabel}
                    </span>
                  </div>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="bg-border/20 my-2" />
              <div className="space-y-1">
                <DropdownMenuItem
                  onClick={() => navigate(getHomePath(role))}
                  className="rounded-xl py-2.5 font-bold cursor-pointer hover:bg-accent/5 focus:bg-accent/5 focus:text-accent group"
                >
                  <LayoutDashboard
                    size={16}
                    className="ms-3 text-content-secondary/60 group-hover:text-accent transition-colors"
                  />
                  <span className="text-[13px]">{t("dashboard")}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => navigate("/settings")}
                  className="rounded-xl py-2.5 font-bold cursor-pointer hover:bg-accent/5 focus:bg-accent/5 focus:text-accent group"
                >
                  <User
                    size={16}
                    className="ms-3 text-content-secondary/60 group-hover:text-accent transition-colors"
                  />
                  <span className="text-[13px]">{t("account_settings")}</span>
                </DropdownMenuItem>
              </div>
              <DropdownMenuSeparator className="bg-border/20 my-2" />
              <DropdownMenuItem
                onClick={() => logout()}
                className="rounded-xl py-3 font-black text-danger/80 hover:text-danger hover:bg-danger/10 focus:text-danger focus:bg-danger/10 cursor-pointer group"
              >
                <LogOut
                  size={16}
                  className="ms-3 group-hover:-translate-x-1 transition-transform"
                />
                <span className="text-[13px]">{t("logout")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
