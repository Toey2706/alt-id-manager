import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";

export interface ForkChipMenuOption {
  value: string;
  label: string;
  checked?: boolean;
  separated?: boolean;
}

/**
 * Alt ID Manager: a small chip that opens a menu of options (the upstream
 * ChipMenu is not part of the public free source). Closes on pick, Escape or
 * a click outside.
 */
export function ForkChipMenu({
  ariaLabel,
  title,
  menuLabel,
  options,
  onSelect,
  disabled = false,
  testId,
  children,
}: {
  ariaLabel: string;
  title?: string;
  menuLabel: string;
  options: ForkChipMenuOption[];
  onSelect: (value: string) => void;
  disabled?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span ref={root} className="relative inline-flex">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        disabled={disabled}
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 h-6 shrink-0 rounded-md border theme-border bg-[var(--panel-bg)] px-1.5 text-[11.5px] transition-colors hover:bg-[var(--row-hover)] disabled:opacity-60"
      >
        {children}
      </button>
      {open && (
        <div
          role="menu"
          aria-label={menuLabel}
          className="absolute end-0 top-7 z-50 min-w-[180px] rounded-md border theme-border bg-[var(--panel-bg)] py-1 shadow-lg"
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitemradio"
              aria-checked={o.checked === true}
              onClick={() => {
                setOpen(false);
                onSelect(o.value);
              }}
              className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-start text-[12px] hover:bg-[var(--row-hover)] ${o.separated ? "mt-1 border-t theme-border pt-2" : ""}`}
            >
              <span className="inline-flex w-3.5 justify-center">{o.checked ? <Check size={12} aria-hidden="true" /> : null}</span>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
