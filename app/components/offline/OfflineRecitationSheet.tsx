"use client";

import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import {
  Check,
  ChevronRight,
  Download,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { ReciterCombobox } from "@components/recitation/ReciterCombobox";
import { useRecitation } from "@/app/contexts/RecitationContext";
import { useRecitationDownload } from "@/app/hooks/use-recitation-download";
import { useOnlineStatus } from "@hooks/use-online-status";
import { useCloseOnBackGesture } from "@/app/hooks/use-close-on-back-gesture";
import useTranslations from "@hooks/use-translations";
import { getLanguageDirection, toLocaleNumeral } from "@utils/i18n";
import { offlineDownloadDisplayLabel, surahDisplayName } from "@utils/recitation";
import { RecitationDownloadItem } from "@/app/types/recitation";
import { SurahResult } from "@/app/types";

const JUZ_COUNT = 30;
const bytesToMb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

type RowState = "idle" | "downloading" | "downloaded" | "failed";

const RowIcon = ({
  state,
  onDownload,
  label,
  disabled,
}: {
  state: RowState;
  onDownload: () => void;
  label: string;
  disabled: boolean;
}) => {
  if (state === "downloading") {
    return <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  }
  if (state === "downloaded") {
    return <Check className="size-4 text-primary" strokeWidth={2} />;
  }
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onDownload}
      disabled={disabled}
      className="fq-chrome-btn fq-focus-ring size-8 disabled:opacity-50 disabled:pointer-events-none"
    >
      {state === "failed" ? (
        <RotateCcw className="size-4" strokeWidth={1.8} />
      ) : (
        <Download className="size-4" strokeWidth={1.8} />
      )}
    </button>
  );
};

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5">
    <span className="truncate text-sm text-foreground">{label}</span>
    {children}
  </div>
);

export const OfflineRecitationSheet = () => {
  const locale = useLocale();
  const t = useTranslations();
  const isRTL = getLanguageDirection(locale) === "rtl";
  const isOnline = useOnlineStatus();
  const { reciters, chapters, settings, updateSettings, play } = useRecitation();
  const { downloads, downloadSurah, downloadJuz, deleteDownload, getItemState } =
    useRecitationDownload();

  const [open, setOpen] = useState(false);
  const [sheetContentEl, setSheetContentEl] = useState<HTMLDivElement | null>(null);
  const pendingPlayRef = useRef<RecitationDownloadItem | null>(null);
  useCloseOnBackGesture(open, () => setOpen(false));

  const reciterId = settings.reciterId ?? reciters[0]?.id ?? null;
  const reciter = reciters.find((r) => r.id === reciterId);
  const juzWord = t("juz", "Juz");

  // Downloaded labels are re-derived from live data on every render so
  // entries stored before surah/juz labels were localized (or downloaded
  // under the other locale) display in the current language. Falls back to
  // the persisted label when data isn't resolvable yet.
  const displayLabelFor = useCallback(
    (item: RecitationDownloadItem) =>
      offlineDownloadDisplayLabel(item, {
        chapters,
        reciterName: reciters.find((r) => r.id === item.reciterId)?.translatedName,
        juzWord,
        locale,
      }),
    [chapters, reciters, juzWord, locale],
  );

  // A downloaded item may belong to a different reciter than the one
  // currently selected — play() always reads settings.reciterId, it takes no
  // reciter argument, so a mismatch is synced first and the actual play()
  // call is deferred to the next render, once `play`'s closure has picked up
  // the new reciterId (ADR 0046).
  useEffect(() => {
    const pending = pendingPlayRef.current;
    if (pending && settings.reciterId === pending.reciterId) {
      pendingPlayRef.current = null;
      play(pending.startVerseKey, {
        stopVerseKey: pending.stopVerseKey,
        stopChapterId: pending.stopChapterId,
        rangeRepeatCount: 1,
        id: `download:${pending.kind}:${pending.key}`,
        label: displayLabelFor(pending),
      });
      setOpen(false);
    }
  }, [settings.reciterId, play, displayLabelFor]);

  const handlePlay = (item: RecitationDownloadItem) => {
    if (settings.reciterId !== item.reciterId) {
      pendingPlayRef.current = item;
      updateSettings({ reciterId: item.reciterId });
      return;
    }
    play(item.startVerseKey, {
      stopVerseKey: item.stopVerseKey,
      stopChapterId: item.stopChapterId,
      rangeRepeatCount: 1,
      id: `download:${item.kind}:${item.key}`,
      label: displayLabelFor(item),
    });
    setOpen(false);
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="fq-section-row fq-focus-ring w-full text-start"
        >
          <div className="flex-1 min-w-0">
            <span className="text-[13px] font-medium text-foreground leading-tight">
              {t("offlineRecitation.title", "Offline Recitation")}
            </span>
            <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">
              {t("offlineRecitation.description", "Download a surah or juz' for offline listening.")}
            </p>
          </div>
          <ChevronRight className={isRTL ? "size-4 rotate-180 text-[hsl(var(--control-inert))]" : "size-4 text-[hsl(var(--control-inert))]"} />
        </button>
      </SheetTrigger>
      <SheetContent
        ref={setSheetContentEl}
        side={isRTL ? "left" : "right"}
        dir={getLanguageDirection(locale)}
        closeLabel={t("common.close", "Close")}
        className="w-full sm:max-w-[408px] sm:rounded-s-[24px] gap-0 p-0 flex flex-col overflow-hidden"
      >
        <SheetHeader className="shrink-0 px-12 pb-3.5 pt-[max(1rem,calc(0.75rem+env(safe-area-inset-top,0px)))] border-b fq-chrome-divider text-center">
          <SheetTitle className="text-[15px] font-semibold leading-snug text-foreground">
            {t("offlineRecitation.title", "Offline Recitation")}
          </SheetTitle>
          <SheetDescription className="sr-only">
            {t(
              "offlineRecitation.description",
              "Download a surah or juz' for offline listening.",
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto fq-scroll-nice px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <div>
            <div className="fq-overline">
              {t("recitation.reciter", "Reciter")}
            </div>
            <ReciterCombobox
              reciters={reciters}
              value={reciterId}
              onChange={(id) => updateSettings({ reciterId: id })}
              portalContainer={sheetContentEl}
              trigger={({ selected, open: comboboxOpen }) => (
                <button
                  type="button"
                  aria-expanded={comboboxOpen}
                  className="flex w-full items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2.5 text-start"
                >
                  <span className="truncate text-sm text-foreground">
                    {selected?.translatedName ?? t("recitation.reciterPlaceholder", "Choose a reciter")}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              )}
            />
          </div>

          {!isOnline ? (
            <p className="text-xs text-muted-foreground">
              {t("offlineRecitation.offlineNotice", "Connect to the internet to download.")}
            </p>
          ) : null}

          <Tabs defaultValue="surah">
            <TabsList className="w-full">
              <TabsTrigger value="surah" className="flex-1">
                {t("offlineRecitation.bySurah", "By Surah")}
              </TabsTrigger>
              <TabsTrigger value="juz" className="flex-1">
                {t("offlineRecitation.byJuz", "By Juz")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="surah" className="mt-3 space-y-2 max-h-72 overflow-y-auto fq-scroll-nice">
              {chapters.map((surah: SurahResult) => {
                const state = reciterId ? getItemState("surah", surah.id, reciterId) : "idle";
                const name = surahDisplayName(surah, locale);
                return (
                  <Row key={surah.id} label={name}>
                    <RowIcon
                      state={state}
                      label={t("offlineRecitation.download", "Download")}
                      disabled={!isOnline || !reciterId || !reciter}
                      onDownload={() => {
                        if (!reciterId || !isOnline) return;
                        downloadSurah(
                          surah,
                          reciterId,
                          reciter?.translatedName ?? "",
                          name,
                        );
                      }}
                    />
                  </Row>
                );
              })}
            </TabsContent>

            <TabsContent value="juz" className="mt-3 space-y-2 max-h-72 overflow-y-auto fq-scroll-nice">
              {Array.from({ length: JUZ_COUNT }, (_, i) => i + 1).map((juzNumber) => {
                const state = reciterId ? getItemState("juz", juzNumber, reciterId) : "idle";
                const label = `${juzWord} ${toLocaleNumeral(juzNumber, locale)}`;
                return (
                  <Row
                    key={juzNumber}
                    label={label}
                  >
                    <RowIcon
                      state={state}
                      label={t("offlineRecitation.download", "Download")}
                      disabled={!isOnline || !reciterId || !reciter}
                      onDownload={() => {
                        if (!reciterId || !isOnline) return;
                        downloadJuz(
                          juzNumber,
                          chapters,
                          reciterId,
                          reciter?.translatedName ?? "",
                          label,
                        );
                      }}
                    />
                  </Row>
                );
              })}
            </TabsContent>
          </Tabs>

          <div>
            <div className="fq-overline">
              {t("offlineRecitation.downloaded", "Downloaded")}
            </div>
            {downloads.length === 0 ? (
              <p className="text-xs text-muted-foreground px-1">
                {t("offlineRecitation.noneDownloaded", "Nothing downloaded yet.")}
              </p>
            ) : (
              <div className="space-y-2">
                {downloads.map((item) => (
                  <div
                    key={`${item.kind}:${item.reciterId}:${item.key}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-foreground">{displayLabelFor(item)}</p>
                      <p className="text-xs text-muted-foreground">
                        {toLocaleNumeral(bytesToMb(item.sizeBytes), locale)} {t("offlineRecitation.mb", "MB")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={t("recitation.listen", "Listen")}
                      onClick={() => handlePlay(item)}
                    >
                      <Play className="size-4" strokeWidth={1.8} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-destructive"
                      aria-label={t("offlineRecitation.delete", "Delete")}
                      onClick={() => deleteDownload(item)}
                    >
                      <Trash2 className="size-4" strokeWidth={1.8} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};
