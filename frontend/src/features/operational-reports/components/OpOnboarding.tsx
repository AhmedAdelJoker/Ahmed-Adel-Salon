import { X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { OpSummaryMetric } from "@/features/operational-reports/types";

const STORAGE_KEY = "opRepOnboardingClosed";

function readClosed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * A lightweight first-paint explainer that shows the five headline metrics
 * with one-line definitions, dismissible without a second read.
 */
export function OpOnboarding({ metrics }: { metrics: OpSummaryMetric[] }) {
  const { t } = useTranslation("owner");
  const [closed, setClosed] = useState(readClosed);

  const close = () => {
    setClosed(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Storage may be unavailable; closing is still valid for this visit.
    }
  };

  if (closed) return null;

  return (
    <section
      className="rounded-3xl border border-line bg-raised/80 shadow-soft backdrop-blur-md print:hidden"
      aria-label={t("opRep.onboarding.title")}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-[13px] font-black text-content">{t("opRep.onboarding.title")}</h2>
          <p className="mt-0.5 text-[10.5px] font-bold text-content-secondary">{t("opRep.onboarding.body")}</p>
        </div>
        <button
          type="button"
          onClick={close}
          className="rounded-lg p-1.5 text-content-secondary transition-colors hover:text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          aria-label={t("opRep.onboarding.close")}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 px-5 py-3 sm:grid-cols-3 lg:grid-cols-5">
        {metrics.map((metric, index) => (
          <div key={index} className="rounded-xl border border-line bg-sunken/30 px-3 py-2.5">
            <dt className="text-[9.5px] font-black text-content-secondary">{metric.label}</dt>
            <dd className="mt-0.5 text-[10px] font-bold leading-snug text-content">{metric.definition}</dd>
          </div>
        ))}
      </div>
    </section>
  );
}
