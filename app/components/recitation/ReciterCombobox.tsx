"use client";

import { ReactNode, useId, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MunfasilRule, Reciter } from "@/app/types/recitation";
import { ReciterAvatar } from "@/app/components/recitation/ReciterAvatar";
import useTranslations from "@/app/hooks/use-translations";

type Props = {
  reciters: Reciter[];
  value: number | null;
  onChange: (id: number) => void;
  portalContainer: HTMLElement | null;
  trigger: (ctx: { selected: Reciter | null; open: boolean }) => ReactNode;
  contentClassName?: string;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
};

const GROUP_ORDER: MunfasilRule[] = ["madd", "qasr"];

export const ReciterCombobox = ({
  reciters,
  value,
  onChange,
  portalContainer,
  trigger,
  contentClassName = "w-[--radix-popover-trigger-width] p-0",
  align = "start",
  side,
}: Props) => {
  const [open, setOpen] = useState(false);
  const groupIdPrefix = useId();
  const t = useTranslations();
  const selected = reciters.find((r) => r.id === value) ?? null;

  const groups = useMemo(() => {
    const byRule: Record<MunfasilRule, Reciter[]> = { madd: [], qasr: [] };
    for (const reciter of reciters) {
      const rule: MunfasilRule = reciter.munfasilRule === "qasr" ? "qasr" : "madd";
      byRule[rule].push(reciter);
    }
    return GROUP_ORDER.map((rule) => ({
      rule,
      label:
        rule === "qasr"
          ? t("recitation.qasrMunfasil", "Qasr al-Munfasil")
          : t("recitation.maddMunfasil", "Madd al-Munfasil"),
      items: byRule[rule],
    })).filter((g) => g.items.length > 0);
  }, [reciters, t]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger({ selected, open })}</PopoverTrigger>
      <PopoverContent
        className={contentClassName}
        align={align}
        side={side}
        container={portalContainer}
        onEscapeKeyDown={() => setOpen(false)}
      >
        <div className="max-h-[300px] overflow-y-auto fq-scroll-nice p-1.5 space-y-2">
          {groups.map((group) => {
            const headingId = `${groupIdPrefix}-${group.rule}`;
            return (
              <div key={group.rule} role="group" aria-labelledby={headingId}>
                <div
                  id={headingId}
                  className="flex items-center gap-2 px-2.5 pt-1 pb-1.5 text-[11px] font-medium tracking-wide text-primary/80 select-none"
                >
                  <span>{group.label}</span>
                  <span
                    aria-hidden="true"
                    className="h-px flex-1 bg-gradient-to-l from-transparent via-border/60 to-border/60 rtl:bg-gradient-to-r"
                  />
                </div>
                <div className="divide-y divide-border/20">
                  {group.items.map((reciter) => {
                    const isSelected = reciter.id === value;
                    return (
                      <button
                        key={reciter.id}
                        type="button"
                        onClick={() => {
                          onChange(reciter.id);
                          setOpen(false);
                        }}
                        className="relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 py-2 text-start outline-none transition-colors hover:bg-muted/50"
                      >
                        <ReciterAvatar
                          src={reciter.avatar}
                          className="size-7 border border-border/60"
                          iconClassName="size-3.5"
                        />
                        <span className="flex flex-1 flex-col items-start text-start min-w-0">
                          <span className="text-[13px] font-medium text-foreground leading-tight truncate w-full">
                            {reciter.translatedName}
                          </span>
                          {reciter.style ? (
                            <span className="mt-1 inline-flex items-center rounded-full border border-border/50 bg-muted/60 px-2 py-0.5 text-[11px] leading-none text-muted-foreground">
                              {reciter.style}
                            </span>
                          ) : null}
                        </span>
                        <Check
                          className={`size-3.5 shrink-0 ${isSelected ? "opacity-100 text-primary stroke-[2.5]" : "opacity-0"}`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
};
