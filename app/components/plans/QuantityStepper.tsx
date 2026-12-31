"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { toLocaleNumeral } from "@utils/i18n";

type Props = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** 1 (default) = whole-number stepper; 0.5 = fractional-page mode (ADR 0038). */
  step?: number;
  /** Optional locale for numeral localization (e.g. "ar" -> Arabic-Indic digits). */
  locale?: string;
};

const BUTTON_CLASS =
  "fq-focus-ring grid size-10 flex-none place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-foreground/[0.06] dark:hover:bg-foreground/10 disabled:opacity-40 disabled:hover:bg-card active:scale-95 duration-150";

const roundToStep = (n: number, step: number) => Math.round(n / step) * step;

const normalizeNumericInput = (raw: string): string =>
  raw
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٫/g, ".");

const formatStepperValue = (value: number, locale?: string): string => {
  if (!locale || locale !== "ar") return String(value);
  return toLocaleNumeral(value, locale).replace(".", "٫");
};

// -/+ circular stepper flanking a directly-editable centered number, matching
// the Claude Design reference's pages/day controls (listening wird, husun's
// hifz qty) with typing added — clicking +/- 20 times to go 40 -> 20 is bad UX.
export const QuantityStepper = ({
  value,
  onChange,
  min = 1,
  max,
  step = 1,
  locale,
}: Props) => {
  const isFractional = step < 1 || min < 1;
  // Local draft so a mid-edit empty/partial field doesn't clamp on every
  // keystroke — only committed (clamped/rounded to a step multiple >= min) on blur.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (raw: string) => {
    const normalized = normalizeNumericInput(raw);
    const n = Number(normalized);
    if (Number.isFinite(n) && normalized.trim() !== "") {
      if (step === 1 && min < 1 && n > 0 && n < 1) {
        onChange(min);
      } else {
        let clamped = Math.max(min, roundToStep(n, step));
        if (max !== undefined) clamped = Math.min(clamped, roundToStep(max, step));
        onChange(clamped);
      }
    } else {
      onChange(value);
    }
    setDraft(null);
  };

  return (
    <div className="flex items-center justify-center gap-4">
      <button
        type="button"
        onClick={() => {
          let nextValue: number;
          if (step === 1 && min < 1 && value <= 1) {
            nextValue = min;
          } else {
            nextValue = roundToStep(value - step, step);
          }
          if (max !== undefined && nextValue > max) nextValue = roundToStep(max, step);
          onChange(Math.max(min, nextValue));
        }}
        disabled={value <= min}
        aria-label="-"
        className={BUTTON_CLASS}
      >
        <Minus className="size-4" strokeWidth={2} />
      </button>
      <input
        type="text"
        inputMode={isFractional ? "decimal" : "numeric"}
        value={draft ?? formatStepperValue(value, locale)}
        onChange={(e) =>
          setDraft(
            e.target.value.replace(
              isFractional ? /[^0-9.٠-٩٫]/g : /[^0-9٠-٩]/g,
              ""
            )
          )
        }
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="fq-focus-ring w-14 border-0 bg-transparent text-center text-base font-semibold tabular-nums text-foreground rounded-md"
      />
      <button
        type="button"
        onClick={() => {
          let nextValue: number;
          if (step === 1 && min < 1 && value < 1) {
            nextValue = 1;
          } else {
            nextValue = roundToStep(value + step, step);
          }
          if (max !== undefined) nextValue = Math.min(nextValue, roundToStep(max, step));
          onChange(nextValue);
        }}
        disabled={max !== undefined && value >= max}
        aria-label="+"
        className={BUTTON_CLASS}
      >
        <Plus className="size-4" strokeWidth={2} />
      </button>
    </div>
  );
};
