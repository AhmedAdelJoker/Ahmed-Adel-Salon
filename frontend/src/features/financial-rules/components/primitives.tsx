import React, { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";
import type { LucideIcon } from "lucide-react";
import type {
  FinancialRuleUpdater,
  FinancialRules,
} from "@/features/financial-rules/types";

/** Shared row/input primitives for the financial-rules panels. */

export function ToggleRule({
  rule,
  rules,
  updateRule,
}: {
  rule: { key: string; title: string; description: string; icon: LucideIcon };
  rules: FinancialRules;
  updateRule: FinancialRuleUpdater;
}) {
  const Icon = rule.icon;
  const isChecked = Boolean(rules[rule.key]);
  const titleId = `fr-toggle-${rule.key}-title`;
  const descId = `fr-toggle-${rule.key}-desc`;
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div className="flex min-w-0 items-start gap-3.5">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
            isChecked
              ? "bg-accent/10 text-accent"
              : "border border-line/50 bg-raised text-content-secondary",
          )}
          aria-hidden="true"
        >
          <Icon size={19} />
        </span>
        <div className="min-w-0">
          <p id={titleId} className="text-sm font-bold text-content">
            {rule.title}
          </p>
          <p
            id={descId}
            className="mt-1 text-xs leading-relaxed text-content-secondary"
          >
            {rule.description}
          </p>
        </div>
      </div>
      <Switch
        id={`fr-switch-${rule.key}`}
        checked={isChecked}
        onCheckedChange={(c) => updateRule(rule.key, c)}
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="shrink-0"
      />
    </div>
  );
}

export function SummaryLine({
  label,
  value,
  highlight,
  large,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  highlight?: "success" | "danger" | string;
  large?: boolean;
}) {
  const color =
    highlight === "success"
      ? "text-success"
      : highlight === "danger"
        ? "text-danger"
        : "text-content";
  return (
    <div className="flex items-center justify-between px-1 py-1.5">
      <span
        className={cn(
          "font-semibold text-content-secondary",
          large ? "text-sm" : "text-xs",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "font-black tabular-nums tracking-tight",
          color,
          large ? "text-2xl" : "text-base",
        )}
        dir="ltr"
      >
        {value}
      </span>
    </div>
  );
}

export function NumberField({
  id,
  label,
  value,
  onChange,
  min = 0,
  max,
  hint,
  icon: Icon,
  disabled = false,
  invalid = false,
}: {
  id?: string;
  label: React.ReactNode;
  value: number | string | null | undefined;
  onChange: (_value: number) => void;
  min?: number;
  max?: number | string;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ size?: number | string; className?: string }>;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  // Local text while editing: clearing the field no longer commits 0 on
  // the first keystroke; the value lands on blur (empty/invalid reverts).
  const [text, setText] = useState(() => (value == null ? "" : String(value)));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(value == null ? "" : String(value));
  }, [value, editing]);

  function commit() {
    setEditing(false);
    const parsed = Number(text);
    if (text.trim() === "" || Number.isNaN(parsed)) {
      setText(value == null ? "" : String(value));
      return;
    }
    onChange(parsed);
  }

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="flex items-center gap-2">
        {Icon && (
          <Icon size={15} className="shrink-0 text-content-secondary" aria-hidden="true" />
        )}
        <span className="text-xs font-bold text-content-secondary">{label}</span>
      </label>
      <Input
        id={inputId}
        type="number"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        min={min}
        max={max}
        value={text}
        aria-describedby={hint ? hintId : undefined}
        onFocus={() => setEditing(true)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        onBlur={commit}
        className="h-12 rounded-xl border-line/60 bg-sunken/40 px-4 text-base font-bold tabular-nums shadow-sm focus-visible:ring-accent/30"
        dir="ltr"
      />
      {hint && (
        <p id={hintId} className="text-[11px] leading-relaxed text-content-secondary">
          {hint}
        </p>
      )}
    </div>
  );
}
