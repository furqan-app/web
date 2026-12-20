"use client";

import { useEffect, useState } from "react";
import { Bookmark, Download, Radio } from "lucide-react";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import {
  downloadDevTraceBundle,
  getDevDebugUiSnapshot,
  isDevTraceEnabled,
  recordDevTraceBookmark,
  setDevAudioCaptureEnabled,
  startDevAudioCapture,
  stopDevAudioCapture,
  subscribeDevDebugUi,
  type DevDebugUiSnapshot,
} from "@/app/lib/recitation-tracker/tajweedformer-dev-trace";
import { cn } from "@/lib/utils";

/**
 * Temporary development-only diagnostics pill for TajweedFormer live debugging.
 * Renders nothing outside `NODE_ENV === "development"` and must be removed
 * before shipping.
 */
export function DevRecitationDiagnosticsChip() {
  const { engine, status, mistakeCounts, blockedError } = useMemorization();
  const [snap, setSnap] = useState<DevDebugUiSnapshot>(() =>
    getDevDebugUiSnapshot(),
  );

  const blockedLocation = blockedError?.location ?? null;
  const enabled = isDevTraceEnabled() && engine === "tajweedformer";

  useEffect(() => {
    if (!enabled) return;
    setSnap(getDevDebugUiSnapshot());
    const unsub = subscribeDevDebugUi(() => setSnap(getDevDebugUiSnapshot()));
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === "m") {
        event.preventDefault();
        recordDevTraceBookmark("hotkey", {
          mistakeCounts,
          blockedLocation,
        });
      } else if (key === "s") {
        event.preventDefault();
        downloadDevTraceBundle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      unsub();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [blockedLocation, enabled, mistakeCounts]);

  if (!enabled) return null;

  const isActive = status !== "idle";
  const isListening = status === "listening";
  if (!isActive) return null;

  const handleToggleAudio = () => {
    const next = !snap.audioEnabled;
    setDevAudioCaptureEnabled(next);
    if (isListening) {
      if (next) void startDevAudioCapture();
      else void stopDevAudioCapture();
    }
  };

  return (
    <div
      data-testid="memorization-dev-diagnostics"
      className="fixed bottom-16 start-3 z-50 flex items-center gap-1 rounded-full border border-border bg-card/95 px-2 py-1 text-[11px] font-medium text-foreground shadow-sm backdrop-blur-sm"
    >
      <span className="px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        DEV
      </span>
      <button
        type="button"
        disabled={!snap.hasTrace && !isListening}
        title="Bookmark bug moment (Alt+M)"
        onClick={() =>
          recordDevTraceBookmark("button", {
            mistakeCounts,
            blockedLocation,
          })
        }
        className="fq-focus-ring inline-flex h-7 items-center gap-1 rounded-full px-2 text-foreground transition-colors hover:bg-muted disabled:opacity-40"
      >
        <Bookmark className="size-3.5 text-warning" aria-hidden="true" />
        <span className="tabular-nums">{snap.bookmarkCount}</span>
      </button>
      <button
        type="button"
        aria-pressed={snap.audioEnabled}
        title={
          snap.audioRecording
            ? "Recording local dev audio during active recitation"
            : snap.audioEnabled
              ? "Local dev audio armed — records only while recitation is active"
              : "Local dev audio capture OFF (click before starting to record audio locally)"
        }
        onClick={handleToggleAudio}
        className={cn(
          "fq-focus-ring inline-flex h-7 items-center gap-1 rounded-full px-2 transition-colors hover:bg-muted",
          snap.audioRecording
            ? "text-destructive"
            : snap.audioEnabled
              ? "text-primary"
              : "text-muted-foreground",
        )}
      >
        <Radio
          className={cn(
            "size-3.5",
            snap.audioRecording && "animate-pulse motion-reduce:animate-none",
          )}
          aria-hidden="true"
        />
        <span>
          {snap.audioRecording
            ? "REC"
            : snap.audioEnabled
              ? "Armed"
              : "Audio"}
        </span>
      </button>
      <button
        type="button"
        disabled={!snap.hasTrace}
        title="Download compact trace JSON (+ local audio if recorded) (Alt+S)"
        onClick={() => downloadDevTraceBundle()}
        className="fq-focus-ring inline-flex h-7 items-center gap-1 rounded-full px-2 text-primary transition-colors hover:bg-muted disabled:opacity-40"
      >
        <Download className="size-3.5" aria-hidden="true" />
        <span>Save</span>
      </button>
    </div>
  );
}
