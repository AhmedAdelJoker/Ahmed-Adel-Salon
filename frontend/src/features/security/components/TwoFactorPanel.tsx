import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import QRCode from "qrcode";
import { toast } from "react-hot-toast";
import { ShieldCheck, Smartphone } from "lucide-react";
import api, { isFileOrigin } from "@/services/api";
import { getRefreshToken, saveTokens } from "@/lib/auth/electronTokenStore";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { clearTwoFactorEnrollment } from "@/lib/auth/twoFactorEnrollment";

type PanelStatus = "loading" | "disabled" | "setup" | "enabled";

const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, 6);

export default function TwoFactorPanel() {
  const { t } = useTranslation("common");
  const { refreshUser } = useAuth();
  const [status, setStatus] = useState<PanelStatus>("loading");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");

  const refreshStatus = async () => {
    try {
      const { data } = await api.get("/auth/me");
      setStatus(data?.totp_enabled ? "enabled" : "disabled");
    } catch {
      setStatus((prev) => (prev === "loading" ? "disabled" : prev));
    }
  };

  useEffect(() => {
    void refreshStatus();
  }, []);

  const startSetup = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/auth/2fa/setup");
      setSecret(data.secret as string);
      setQr(await QRCode.toDataURL(data.otpauth_url as string));
      setCode("");
      setStatus("setup");
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast.error(
        typeof detail === "string" ? detail : t("personalSettings.twoFactor.startFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async () => {
    if (code.trim().length !== 6) {
      toast.error(t("personalSettings.twoFactor.enterSixDigits"));
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post("/auth/2fa/enable", { code: code.trim() });
      toast.success(t("personalSettings.twoFactor.enabledToast"));
      setQr("");
      setSecret("");
      setCode("");
      clearTwoFactorEnrollment();
      // The enrolment token is restricted to the 2FA endpoints. The server
      // just issued a full session (same proof as a 2FA login): adopt it
      // instead of bouncing the user to the login screen.
      if (isFileOrigin) {
        if (data?.access_token) {
          saveTokens({
            accessToken: data.access_token,
            refreshToken: data.refresh_token ?? getRefreshToken(),
          });
          await refreshUser();
        }
      } else {
        // Web mode: the server attached the new session as httpOnly cookies
        // on this response. setAuthToken is a no-op here, and the tokens in
        // the body must not reach localStorage.
        await refreshUser();
      }
      setStatus("enabled");
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast.error(
        typeof detail === "string" ? detail : t("personalSettings.twoFactor.invalidCode"),
      );
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!password) {
      toast.error(t("personalSettings.twoFactor.enterPassword"));
      return;
    }
    setBusy(true);
    try {
      await api.post("/auth/2fa/disable", { password });
      toast.success(t("personalSettings.twoFactor.disabledToast"));
      setPassword("");
      await refreshStatus();
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast.error(
        typeof detail === "string" ? detail : t("personalSettings.twoFactor.disableFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const panelTitle = t("personalSettings.twoFactor.title");
  const panelSubtitle = t("personalSettings.twoFactor.subtitle");

  return (
    <ContentPanel title={panelTitle} subtitle={panelSubtitle}>
      <div className="space-y-5 max-w-xl">
        <div className="flex items-center gap-3">
          <span className="h-10 w-10 rounded-xl bg-accent/10 border border-accent/10 flex items-center justify-center text-accent">
            <Smartphone size={18} aria-hidden="true" />
          </span>
          {status === "loading" && (
            <Badge variant="secondary">{t("personalSettings.twoFactor.checking")}</Badge>
          )}
          {status === "enabled" && (
            <Badge variant="success">
              <ShieldCheck size={12} aria-hidden="true" /> {t("personalSettings.twoFactor.enabled")}
            </Badge>
          )}
          {status !== "enabled" && status !== "loading" && (
            <Badge variant="secondary">{t("personalSettings.twoFactor.disabled")}</Badge>
          )}
        </div>

        {status === "disabled" && (
          <div className="space-y-3">
            <p className="text-xs font-bold text-content-secondary leading-relaxed">
              {t("personalSettings.twoFactor.intro")}
            </p>
            <Button onClick={startSetup} loading={busy} className="h-11 rounded-xl px-8 text-xs font-black">
              {t("personalSettings.twoFactor.startSetup")}
            </Button>
          </div>
        )}

        {status === "setup" && (
          <div className="space-y-4">
            {qr && (
              <img
                src={qr}
                alt={t("personalSettings.twoFactor.qrAlt")}
                loading="lazy"
                decoding="async"
                className="h-44 w-44 rounded-2xl border border-line bg-white p-2"
              />
            )}
            {secret && (
              <p className="text-[11px] font-bold text-content-secondary leading-relaxed">
                {t("personalSettings.twoFactor.manualKey")}{" "}
                <span dir="ltr" className="text-content tabular-nums">{secret}</span>
              </p>
            )}
            <div className="space-y-1.5">
              <label htmlFor="totp-setup-code" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                {t("personalSettings.twoFactor.codeLabel")}
              </label>
              <Input
                id="totp-setup-code"
                value={code}
                onChange={(e) => setCode(onlyDigits(e.target.value))}
                className="h-11 rounded-xl bg-sunken border-line/60 font-bold text-center tracking-[0.5em]"
                placeholder="••••••"
                autoComplete="one-time-code"
                inputMode="numeric"
                dir="ltr"
              />
            </div>
            <div className="flex gap-3">
              <Button onClick={confirmEnable} loading={busy} className="h-11 rounded-xl px-8 text-xs font-black">
                {t("personalSettings.twoFactor.enable")}
              </Button>
              <Button variant="outline" onClick={() => { setStatus("disabled"); setQr(""); setSecret(""); setCode(""); }} className="h-11 rounded-xl px-8 text-xs font-black">
                {t("personalSettings.twoFactor.cancel")}
              </Button>
            </div>
          </div>
        )}

        {status === "enabled" && (
          <div className="space-y-3">
            <p className="text-xs font-bold text-content-secondary leading-relaxed">
              {t("personalSettings.twoFactor.disableIntro")}
            </p>
            <div className="space-y-1.5">
              <label htmlFor="totp-disable-password" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                {t("personalSettings.twoFactor.currentPassword")}
              </label>
              <Input
                id="totp-disable-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="••••••••"
                className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
              />
            </div>
            <Button variant="danger" onClick={disable} loading={busy} className="h-11 rounded-xl px-8 text-xs font-black">
              {t("personalSettings.twoFactor.disable")}
            </Button>
          </div>
        )}
      </div>
    </ContentPanel>
  );
}
