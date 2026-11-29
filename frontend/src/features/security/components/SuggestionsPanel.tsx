import { useMemo, useState } from "react";
import { Lightbulb, Send, Sparkles, MessageSquarePlus, Clock3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/EmptyState";
import { formatDate } from "@/features/security/utils";
import type { SecuritySuggestion } from "@/features/security/hooks/useSecurityAccess";

type Props = {
  suggestions: SecuritySuggestion[];
  onAdd: (category: string, message: string) => Promise<boolean>;
  loading?: boolean;
};

const CATEGORIES = ["idea", "issue", "improvement", "security"] as const;

export default function SuggestionsPanel({ suggestions, onAdd, loading }: Props) {
  const { t } = useTranslation("owner");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("improvement");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const categoryLabel = (id: string) =>
    t(`securityHub.suggestions.categories.${id}`, { defaultValue: id });

  const canSubmit = message.trim().length >= 3 && !submitting;

  const recent = useMemo(() => suggestions.slice(0, 12), [suggestions]);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    const ok = await onAdd(categoryLabel(category), message.trim());
    setSubmitting(false);
    if (ok) setMessage("");
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <Card className="rounded-3xl border border-line bg-raised p-6 shadow-sm xl:col-span-1">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent border border-accent/10">
            <MessageSquarePlus size={20} />
          </div>
          <div>
            <h2 className="text-lg font-black text-content">
              {t("securityHub.suggestions.formTitle")}
            </h2>
            <p className="text-xs font-bold text-content-secondary">
              {t("securityHub.suggestions.formDesc")}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <label className="block space-y-2">
            <span className="text-xs font-black text-content-secondary">
              {t("securityHub.suggestions.categoryLabel")}
            </span>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((id) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCategory(id)}
                    className={[
                      "rounded-xl border px-3 py-2 text-xs font-black transition-colors",
                      active
                        ? "border-accent/30 bg-accent-soft text-accent"
                        : "border-line bg-sunken text-content-secondary hover:text-content",
                    ].join(" ")}
                  >
                    {categoryLabel(id)}
                  </button>
                );
              })}
            </div>
          </label>

          <label className="block space-y-2">
            <span className="text-xs font-black text-content-secondary">
              {t("securityHub.suggestions.messageLabel")}
            </span>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={5}
              maxLength={2000}
              placeholder={t("securityHub.suggestions.messagePlaceholder")}
              className="w-full rounded-2xl border border-line bg-sunken px-4 py-3 text-sm font-bold text-content placeholder:text-content-secondary/60 focus:bg-raised focus:outline-none focus:ring-2 focus:ring-accent/20 resize-none"
            />
            <div className="flex items-center justify-between text-[11px] font-bold text-content-secondary">
              <span>{t("securityHub.suggestions.minChars")}</span>
              <span className="tabular-nums">{message.trim().length}/2000</span>
            </div>
          </label>

          <Button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className="h-11 w-full rounded-2xl bg-accent text-white hover:bg-accent/90"
          >
            <Send size={16} className="ms-2" />
            {submitting ? t("securityHub.suggestions.sending") : t("securityHub.suggestions.submit")}
          </Button>

          <div className="rounded-2xl border border-line bg-sunken p-3 text-[11px] font-bold text-content-secondary leading-6">
            <Sparkles size={14} className="inline-block me-1 text-accent" />
            {t("securityHub.suggestions.hint")}
          </div>
        </div>
      </Card>

      <Card className="rounded-3xl border border-line bg-raised p-6 shadow-sm xl:col-span-2">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-warning-soft text-warning border border-warning/10">
              <Lightbulb size={20} />
            </div>
            <div>
              <h2 className="text-lg font-black text-content">
                {t("securityHub.suggestions.listTitle")}
              </h2>
              <p className="text-xs font-bold text-content-secondary">
                {t("securityHub.suggestions.listDesc")}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="rounded-xl px-3 py-1">
            {recent.length}
          </Badge>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl bg-sunken" />
            ))}
          </div>
        ) : recent.length === 0 ? (
          <EmptyState
            variant="table"
            icon={Lightbulb}
            title={t("securityHub.suggestions.emptyTitle")}
            message={t("securityHub.suggestions.emptyDesc")}
          />
        ) : (
          <div className="space-y-3">
            {recent.map((s, idx) => (
              <div
                key={String(s.id ?? idx)}
                className="rounded-2xl border border-line bg-sunken/60 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-bold text-content leading-6 break-words">
                    {s.description || "—"}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-content-secondary shrink-0">
                    <Clock3 size={12} />
                    {formatDate(s.created_at)}
                  </span>
                </div>
                {s.user_name ? (
                  <p className="mt-2 text-[11px] font-bold text-content-secondary">
                    {t("securityHub.suggestions.by", { name: s.user_name })}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}