import { useTranslation } from "react-i18next";
import { Eye, Percent, Printer, Zap, type LucideIcon } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import type { PrintSettings } from "@/features/settings/types";

type PrintSettingsCardProps = {
  printSettings: PrintSettings;
  onChange: (next: PrintSettings) => void;
};

type PrintRow = {
  id: string;
  label: string;
  key: "showLogo" | "showTax" | "autoPrint";
  icon: LucideIcon;
};

/** Persisted receipt preferences: paper width is chosen in the preview. */
export function PrintSettingsCard({ printSettings, onChange }: PrintSettingsCardProps) {
  const { t: ot } = useTranslation("owner");

  const rows: PrintRow[] = [
    { id: "settings-print-logo", label: ot("settings.printShowLogo"), key: "showLogo", icon: Eye },
    { id: "settings-print-tax", label: ot("settings.printShowTax"), key: "showTax", icon: Percent },
    { id: "settings-print-auto", label: ot("settings.printAutoPrint"), key: "autoPrint", icon: Zap },
  ];

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-raised p-4 shadow-elev1 print:hidden sm:p-5">
      <div className="flex items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
          aria-hidden="true"
        >
          <Printer size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold leading-tight text-content">
            {ot("settings.printSettingsTitle")}
          </p>
          <p className="text-xs leading-relaxed text-content-tertiary">
            {ot("settings.printSettingsSubtitle")}
          </p>
        </div>
      </div>
      <div className="space-y-2">
        {rows.map((row) => {
          const Icon = row.icon;
          const enabled = printSettings[row.key];
          return (
            <label
              key={row.id}
              htmlFor={row.id}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-sunken/40 px-3.5 py-3 text-sm font-medium text-content transition-colors hover:border-accent/40 hover:bg-accent/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/60"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  className={
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors " +
                    (enabled
                      ? "bg-accent/10 text-accent"
                      : "bg-sunken text-content-tertiary")
                  }
                  aria-hidden="true"
                >
                  <Icon size={14} />
                </span>
                <span className="truncate">{row.label}</span>
              </span>
              <Switch
                id={row.id}
                checked={enabled}
                onCheckedChange={(checked) => onChange({ ...printSettings, [row.key]: checked })}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}
