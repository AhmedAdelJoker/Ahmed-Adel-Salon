import React, { useEffect, useState } from "react";
import { Plus, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import InlineNotice from "@/components/shared/InlineNotice";
import { cn } from "@/lib/core/utils";
import type { IncomeTaxBracket } from "@/features/financial-rules/types";

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

/**
 * Income-tax bracket ladder editor. Inputs keep local text while editing
 * and commit on blur (empty "up to" commits the open-ended null), so
 * retyping a threshold never flashes through 0/null mid-keystroke.
 */
export function BracketsEditor({
  brackets,
  disabled,
  invalid,
  onChange,
  t,
}: {
  brackets: IncomeTaxBracket[];
  disabled: boolean;
  invalid: boolean;
  onChange: (next: IncomeTaxBracket[]) => void;
  t: TranslateFn;
}) {
  function updateBracket(index: number, patch: Partial<IncomeTaxBracket>) {
    const next = brackets.map((bracket, i) =>
      i === index ? { ...bracket, ...patch } : bracket,
    );
    onChange(next);
  }

  return (
    <div className={cn("space-y-3", disabled && "opacity-60")}>
      {!disabled && invalid && (
        <InlineNotice
          tone="warning"
          className="rounded-xl border-warning-line bg-warning-bg text-warning"
        >
          {t("finRules.bracketsInvalid")}
        </InlineNotice>
      )}
      {brackets.map((bracket, index) => (
        <div key={index} className="flex flex-wrap items-end gap-3">
          <BracketNumberInput
            id={`br-upto-${index}`}
            label={t("finRules.brackets.upTo")}
            disabled={disabled}
            invalid={invalid}
            value={bracket.upTo}
            placeholder={t("finRules.brackets.openEnded")}
            onCommit={(parsed) =>
              updateBracket(index, { upTo: parsed === null ? null : parsed })
            }
          />
          <BracketNumberInput
            id={`br-rate-${index}`}
            label={t("finRules.brackets.rate")}
            disabled={disabled}
            invalid={invalid}
            value={bracket.rate}
            min={0}
            max={100}
            onCommit={(parsed) =>
              updateBracket(index, { rate: parsed ?? 0 })
            }
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled || brackets.length <= 1}
            aria-label={`${t("finRules.brackets.remove")} ${index + 1}`}
            onClick={() =>
              onChange(brackets.filter((_, i) => i !== index))
            }
            className="h-11 w-11 rounded-xl text-content-tertiary hover:bg-danger-bg hover:text-danger-content"
          >
            <XCircle size={16} aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        id="fr-brackets-add"
        disabled={disabled}
        onClick={() => onChange([...brackets, { upTo: null, rate: 0 }])}
        className="min-h-11 gap-2 rounded-xl font-bold"
      >
        <Plus size={15} aria-hidden="true" />
        {t("finRules.brackets.add")}
      </Button>
    </div>
  );
}

function BracketNumberInput({
  id,
  label,
  value,
  disabled,
  invalid = false,
  min,
  max,
  placeholder,
  onCommit,
}: {
  id: string;
  label: string;
  value: number | null;
  disabled: boolean;
  invalid?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  onCommit: (parsed: number | null) => void;
}) {
  const [text, setText] = useState(() => (value == null ? "" : String(value)));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(value == null ? "" : String(value));
  }, [value, editing]);

  function commit() {
    setEditing(false);
    if (text.trim() === "") {
      onCommit(null);
      return;
    }
    const parsed = Number(text);
    if (Number.isNaN(parsed)) {
      setText(value == null ? "" : String(value));
      return;
    }
    onCommit(parsed);
  }

  return (
    <label htmlFor={id} className="min-w-28 flex-1">
      <span className="mb-1 block text-[11px] font-bold text-content-secondary">
        {label}
      </span>
      <Input
        id={id}
        type="number"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        min={min}
        max={max}
        dir="ltr"
        value={text}
        placeholder={placeholder}
        onFocus={() => setEditing(true)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        onBlur={commit}
        className="h-11 rounded-xl tabular-nums"
      />
    </label>
  );
}
