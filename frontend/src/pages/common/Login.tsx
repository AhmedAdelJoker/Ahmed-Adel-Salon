import React, { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import { motion } from "framer-motion";
import { Eye, EyeOff, Lock, ShieldCheck, Sparkles, Scissors, User, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth, TotpRequiredError } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import ThemeSwitcher from "@/components/shared/ThemeSwitcher";
import { Input } from "@/components/ui/input";

const REMEMBER_USERNAME_KEY = "salonpro_remembered_username";

function InfoChip({ icon, title, label }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-accent/20 bg-bg-card/40 p-5 shadow-2xl backdrop-blur-xl transition-all hover:border-accent/40 group">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent group-hover:scale-110 transition-transform">
        {icon}
      </div>
      <div>
        <div className="text-[13px] font-black text-content leading-tight mb-1 tracking-tight">
          {title}
        </div>
        <div className="text-[9px] font-black uppercase tracking-[0.2em] text-accent/60">
          {label}
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  const { t } = useTranslation("common");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [totpRequired, setTotpRequired] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberUsername, setRememberUsername] = useState(false);
  const { login: loginUser, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Set by pages that deliberately end the session (e.g. a password change
  // invalidates every token). Rendered once on the login screen.
  const notice = (location.state as { message?: string } | null)?.message;

  useEffect(() => {
    try {
      const remembered = localStorage.getItem(REMEMBER_USERNAME_KEY);
      if (remembered) {
        setUsername(remembered);
        setRememberUsername(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  if (user) return <Navigate to="/" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      toast.error(t("login.missingFields"));
      return;
    }

    setIsSubmitting(true);
    try {
      await loginUser(trimmedUsername, password, totpRequired ? totp.trim() : undefined);
      try {
        if (rememberUsername) localStorage.setItem(REMEMBER_USERNAME_KEY, trimmedUsername);
        else localStorage.removeItem(REMEMBER_USERNAME_KEY);
      } catch {
        // ignore storage errors
      }
      toast.success(t("login.success"));
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof TotpRequiredError || (err as { code?: string })?.code === "TOTP_REQUIRED") {
        setTotpRequired(true);
        toast.error(t("login.totpRequired"));
      } else {
        toast.error(t("login.invalidCredentials"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main
      className="relative min-h-screen overflow-hidden bg-bg-main text-content selection:bg-accent selection:text-bg-main"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-bg-main via-bg-sunken to-bg-main" />
      <div className="absolute top-[-10%] right-[-10%] h-[50%] w-[50%] rounded-full bg-accent/5 blur-[120px] animate-pulse" />
      <div className="absolute bottom-[-10%] left-[-10%] h-[50%] w-[50%] rounded-full bg-accent/5 blur-[120px] animate-pulse" />

      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage: "radial-gradient(var(--accent) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />

      <div className="relative z-10 grid min-h-screen grid-cols-1 lg:grid-cols-2">
        <section className="hidden flex-col justify-between p-12 lg:flex xl:p-20">
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-4"
          >
            <div className="relative group">
              <div className="absolute inset-0 rounded-2xl bg-accent/20 blur-md group-hover:bg-accent/40 transition-all duration-500" />
              <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-bg-raised to-bg-sunken border border-accent/30 text-accent shadow-2xl">
                <Scissors size={28} strokeWidth={2.5} />
              </div>
            </div>
            <div>
              <div className="text-2xl font-black tracking-tighter text-content leading-tight">
                Salon Pro
              </div>
              <div className="text-[10px] font-black uppercase tracking-[0.3em] text-accent/70">
                {t("login.brandTagline")}
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-xl space-y-10"
          >
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent/10 border border-accent/20">
              <Sparkles size={14} className="text-accent animate-pulse" />
              <span className="text-[11px] font-black text-accent">
                {t("login.heroEyebrow")}
              </span>
            </div>

            {/* h2, not h1: this panel is hidden below lg, so the form
                title below carries the page h1 at every width. */}
            <h2 className="text-5xl font-black leading-[1.1] tracking-tight text-content xl:text-7xl">
              {t("login.heroTitle1")} <br />
              <span className="text-accent">
                {t("login.heroTitle2")}
              </span>
            </h2>

            <p className="max-w-md text-lg font-bold leading-relaxed text-content-secondary/80">
              {t("login.heroDesc")}
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <InfoChip icon={<ShieldCheck size={20} />} title={t("login.featureSecurity")} label={t("login.featureSecurityLabel")} />
              <InfoChip icon={<Zap size={20} />} title={t("login.featurePerformance")} label={t("login.featurePerformanceLabel")} />
              <InfoChip icon={<Sparkles size={20} />} title={t("login.featureDesign")} label={t("login.featureDesignLabel")} />
            </div>
          </motion.div>

          <div className="flex items-center gap-6">
            <div className="h-[1px] w-12 bg-accent/20" />
            <div className="text-[11px] font-black text-content-secondary/40 uppercase tracking-[0.4em]">
              Salon Pro Elite · MMXXVI
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center p-6 sm:p-12">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="w-full max-w-md"
          >
            <div className="flex flex-col items-center mb-10 lg:hidden">
              <div className="relative h-16 w-16 mb-4 flex items-center justify-center rounded-3xl bg-gradient-to-br from-bg-raised to-bg-sunken border border-accent/30 text-accent shadow-2xl">
                <Scissors size={32} strokeWidth={2.5} />
              </div>
              <div className="text-2xl font-black tracking-tighter text-content">Salon Pro</div>
              <div className="text-[9px] font-black uppercase tracking-[0.3em] text-accent/70 mt-1">
                {t("login.brandTagline")}
              </div>
            </div>

            <Card className="relative overflow-hidden border-line/10 bg-bg-card/40 shadow-[0_50px_100px_-20px_rgba(0,0,0,0.5)] backdrop-blur-3xl rounded-[2.5rem] px-4 py-8">
              <div className="absolute inset-0 pointer-events-none rounded-[2.5rem] border border-accent/10 m-[1px]" />

              <CardHeader className="space-y-4 text-center">
                <div className="mx-auto relative group">
                  <div className="absolute inset-0 rounded-2xl bg-accent/10 blur-md" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/5 text-accent border border-accent/20">
                    <Lock size={28} strokeWidth={2.5} />
                  </div>
                </div>
                <div>
                  {/* h1: the marketing panel above is hidden below lg
                      (its title is h2), so the form title carries the
                      single visible h1 at every width. */}
                  <h1 className="text-2xl font-extrabold text-content tracking-tight">
                    {t("login.title")}
                  </h1>
                  <CardDescription className="text-xs font-bold text-content-secondary mt-2">
                    {t("login.subtitle")}
                  </CardDescription>
                </div>
              </CardHeader>

              <CardContent className="mt-6">
                {notice ? (
                  <div
                    role="status"
                    className="mb-5 rounded-2xl border border-accent/25 bg-accent/10 px-4 py-3 text-xs font-bold leading-relaxed text-accent"
                  >
                    {notice}
                  </div>
                ) : null}
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="space-y-2">
                    <label className="text-[11px] font-black text-content-secondary me-2" htmlFor="login-username">
                      {t("login.username")}
                    </label>
                    <div className="relative group">
                      <div className="absolute inset-y-0 right-5 flex items-center text-content-secondary group-focus-within:text-accent transition-colors">
                        <User size={18} strokeWidth={2.5} />
                      </div>
                      <Input
                        id="login-username"
                        value={username || ""}
                        onChange={(event) => setUsername(event.target.value)}
                        className="h-14 pe-14 bg-bg-main/50 border-line/40 focus:border-accent/40 rounded-2xl text-[14px] font-bold"
                        placeholder={t("login.usernamePlaceholder")}
                        autoComplete="username"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between me-2">
                      <label className="text-[11px] font-black text-content-secondary" htmlFor="login-password">
                        {t("login.password")}
                      </label>
                      <button
                        type="button"
                        className="text-[10px] font-black text-accent/60 hover:text-accent transition-colors"
                        onClick={() => toast(t("login.forgotPasswordHint"))}
                      >
                        {t("login.forgotPassword")}
                      </button>
                    </div>
                    <div className="relative group">
                      <div className="absolute inset-y-0 right-5 flex items-center text-content-secondary group-focus-within:text-accent transition-colors">
                        <Lock size={18} strokeWidth={2.5} />
                      </div>
                      <Input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        value={password || ""}
                        onChange={(event) => setPassword(event.target.value)}
                        className="h-14 pe-14 ps-12 bg-bg-main/50 border-line/40 focus:border-accent/40 rounded-2xl text-[14px] font-bold"
                        placeholder={t("login.passwordPlaceholder")}
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute inset-y-0 left-4 flex items-center text-content-secondary hover:text-accent transition-colors"
                        aria-label={t(showPassword ? "login.hidePassword" : "login.showPassword")}
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-bold text-content-secondary cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberUsername}
                      onChange={(e) => setRememberUsername(e.target.checked)}
                      className="h-4 w-4 rounded border-line/60 accent-accent"
                    />
                    {t("login.rememberMe")}
                  </label>

                  {totpRequired && (
                    <div className="space-y-2">
                      <label className="text-[11px] font-black text-content-secondary me-2" htmlFor="login-totp">
                        {t("login.totpLabel")}
                      </label>
                      <div className="relative group">
                        <div className="absolute inset-y-0 right-5 flex items-center text-content-secondary group-focus-within:text-accent transition-colors">
                          <ShieldCheck size={18} strokeWidth={2.5} />
                        </div>
                        <Input
                          id="login-totp"
                          value={totp || ""}
                          onChange={(event) => setTotp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                          className="h-14 pe-14 bg-bg-main/50 border-line/40 focus:border-accent/40 rounded-2xl text-[14px] font-bold text-center tracking-[0.5em]"
                          placeholder={t("login.totpPlaceholder")}
                          autoComplete="one-time-code"
                          inputMode="numeric"
                          dir="ltr"
                          required={totpRequired}
                        />
                      </div>
                    </div>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    loading={isSubmitting}
                    className="h-14 w-full rounded-2xl bg-accent hover:bg-accent-strong text-bg-main font-black text-[15px] shadow-xl shadow-accent/20 transition-all active:scale-[0.98]"
                  >
                    {isSubmitting ? t("login.submitting") : t("login.submit")} <Zap size={18} className="me-2 fill-current" />
                  </Button>
                </form>

                <div className="mt-10 pt-6 border-t border-line/10 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span className="text-[10px] font-black text-content-secondary">
                      {t("login.systemOnline")}
                    </span>
                  </div>
                  <ThemeSwitcher />
                </div>
              </CardContent>
            </Card>

            <div className="mt-8 text-center">
              <p className="text-[10px] font-bold text-content-secondary/40 uppercase tracking-[0.2em]">
                {t("login.poweredBy")}
              </p>
            </div>
          </motion.div>
        </section>
      </div>
    </main>
  );
}