import { useTranslation } from "react-i18next";

import { Switch } from "@/components/ui/switch";
import type { PrintSettings } from "@/features/settings/types";

type PrintSettingsCardProps = {
  printSettings: PrintSettings;
  onChange: (next: PrintSettings) => void;
};

/** Persisted receipt preferences: paper width is chosen in the preview. */
export function PrintSettingsCard({ printSettings, onChange }: PrintSettingsCardProps) {
  const { t: ot } = useTranslation("owner");

  const rows = [
    { id: "settings-print-logo", label: ot("settings.printShowLogo"), key: "showLogo" as const },
    { id: "settings-print-tax", label: ot("settings.printShowTax"), key: "showTax" as const },
    { id: "settings-print-auto", label: ot("settings.printAutoPrint"), key: "autoPrint" as const },
  ];

  return (
    <div className="rounded-2xl border border-line bg-sunken/40 p-4 space-y-3 print:hidden">
      <div>
        <p className="text-label-sm font-semibold text-content">{ot("settings.printSettingsTitle")}</p>
        <p className="text-label-sm text-content-secondary">{ot("settings.printSettingsSubtitle")}</p>
      </div>
      <div className="space-y-2.5">
        {rows.map((row) => (
          <label
            key={row.id}
            htmlFor={row.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-raised px-3 py-2 text-label-sm font-semibold text-content"
          >
            {row.label}
            <Switch
              id={row.id}
              checked={printSettings[row.key]}
              onCheckedChange={(checked) => onChange({ ...printSettings, [row.key]: checked })}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
