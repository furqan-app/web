import { SurahResult } from "@types";
import { SurahListItem } from "@components/SurahListItem";
import { cn } from "@/lib/utils";

type Props = {
  surahs: SurahResult[];
  className?: string;
  activeSurahId?: number;
  variant?: "card" | "compact";
};

export const SurahList = ({ surahs, className, activeSurahId, variant = "card" }: Props) => {
  const renderItem = (surah: SurahResult) => (
    <SurahListItem key={surah.id} surah={surah} isActive={surah.id === activeSurahId} variant={variant} />
  );

  if (variant === "compact") {
    return (
      <div className={cn("flex flex-col divide-y divide-border/70", className)}>
        {surahs.map(renderItem)}
      </div>
    );
  }

  return (
    <ul role="list" className={cn("grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 md:gap-4", className)}>
      {surahs.map((surah) => (
        <li key={surah.id} className="min-w-0 only:col-span-full">
          {renderItem(surah)}
        </li>
      ))}
    </ul>
  );
};
