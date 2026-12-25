"use client";

import type { KeyboardEvent } from "react";

interface TabsProps<T extends string> {
  /** Prefix for tab/panel ids: `${id}-tab-x` controls `${id}-panel`. */
  id: string;
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** Segmented tablist with arrow-key navigation and a roving tab stop. */
export function Tabs<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  className = "",
}: TabsProps<T>) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const current = options.findIndex((option) => option.value === value);
    const next = options[(current + step + options.length) % options.length];
    onChange(next.value);
    document.getElementById(`${id}-tab-${next.value}`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={`flex items-center gap-1 border border-border bg-surface p-1 ${className}`}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            id={`${id}-tab-${option.value}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`${id}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={`motion-fade min-h-11 flex-1 rounded-sm border px-3 text-sm font-semibold ${
              selected
                ? "border-border bg-base text-text"
                : "border-transparent text-muted hover:text-text"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
