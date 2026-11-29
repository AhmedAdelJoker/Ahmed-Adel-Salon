"use client";

import * as React from "react";
import { Clock, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/core/utils";

export interface TimePickerProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  step?: number; // minutes, default 300 (5 min)
  className?: string;
}

const generateTimes = (step: number) => {
  const times: string[] = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += step) {
      times.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
  }
  return times;
};

export function TimePicker({
  value,
  onChange,
  label,
  disabled = false,
  required = false,
  error = false,
  step = 300,
  className,
}: TimePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [filter, setFilter] = React.useState("");
  const times = React.useMemo(() => generateTimes(step), [step]);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const filteredTimes = times.filter((t) =>
    t.toLowerCase().includes(filter.toLowerCase())
  );

  const selectTime = (time: string) => {
    onChange(time);
    setOpen(false);
    setFilter("");
  };

  const isSelected = (time: string) => time === value;

  return (
    <div className={cn("relative w-full", className)}>
      {label && (
        <label className="text-[10px] font-black text-content-secondary mb-1 block">
          {label}
        </label>
      )}
      <div
        className={cn(
          "relative group",
          error ? "border-danger-line" : "border-line",
          disabled && "bg-sunken opacity-60"
        )}
      >
        <input
          type="text"
          readOnly
          value={value || "--:--"}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 200)}
          onChange={(e) => {
            setFilter(e.target.value);
            setOpen(true);
          }}
          className={cn(
            "w-full h-10 rounded-xl bg-raised border-transparent font-black text-xs tabular-nums px-3 py-2 focus:outline-none focus:ring-0",
            disabled && "cursor-not-allowed"
          )}
          placeholder="--:--"
        />
        <div className="absolute inset-y-0 right-0 flex items-center pr-2 pointer-events-none">
          <Clock size={14} className="text-content-secondary opacity-50 group-hover:text-content" />
        </div>

        {open && (
          <div
            className="absolute z-50 mt-1 w-full max-h-[240px] rounded-xl border border-line bg-raised shadow-lg overflow-auto"
            role="listbox"
            aria-label={label || "Time selection"}
          >
            <div className="p-2 border-b border-line/50">
              <input
                type="text"
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="بحث بالوقت..."
                className="w-full h-8 rounded-lg border border-line px-2 py-1 text-xs text-black outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
            <div className="py-1">
              {filteredTimes.map((time) => (
                <button
                  key={time}
                  role="option"
                  aria-selected={isSelected(time)}
                  onClick={() => selectTime(time)}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-2 text-xs text-left transition-colors",
                    isSelected(time)
                      ? "bg-accent text-white"
                      : "text-content-secondary hover:bg-accent/10 hover:text-accent"
                  )}
                >
                  <span>{time}</span>
                  {isSelected(time) ? <CheckCircle2 size={14} className="text-white" /> : null}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {required && !value && (
        <p className="mt-1 text-[9px] font-bold text-danger">مطلوب</p>
      )}
      {error && (
        <p className="mt-1 text-[9px] font-bold text-danger">صيغة الوقت غير صحيحة</p>
      )}
    </div>
  );
}