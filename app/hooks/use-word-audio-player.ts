"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getWordAudioUrl } from "@/app/constants/word-audio";
import type { WordRef } from "@/app/lib/recitation-tracker";
import { wordAudioPath } from "@/app/lib/recitation-tracker/mistake-copy";

export type WordAudioPlayerState = {
  playingKey: string | null;
  playWordAudio: (key: string, ref: WordRef) => void;
  stopWordAudio: () => void;
};

/**
 * Shared single-clip word-audio playback hook for memorization feedback surfaces.
 * Guards completion/error callbacks against superseded clips so an older audio
 * element can never clear the active playing state of a newer clip.
 */
export function useWordAudioPlayer(): WordAudioPlayerState {
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopWordAudio = useCallback(() => {
    const current = audioRef.current;
    audioRef.current = null;
    if (current) {
      current.onended = null;
      current.onerror = null;
      current.pause();
    }
    setPlayingKey(null);
  }, []);

  const playWordAudio = useCallback((key: string, ref: WordRef) => {
    if (typeof Audio === "undefined") return;
    const prev = audioRef.current;
    if (prev) {
      prev.onended = null;
      prev.onerror = null;
      prev.pause();
    }
    const audio = new Audio(getWordAudioUrl(wordAudioPath(ref)));
    audioRef.current = audio;
    setPlayingKey(key);
    const done = () => {
      if (audioRef.current !== audio) return;
      audioRef.current = null;
      setPlayingKey((active) => (active === key ? null : active));
    };
    audio.onended = done;
    audio.onerror = done;
    try {
      void audio.play()?.catch(done);
    } catch {
      done();
    }
  }, []);

  useEffect(
    () => () => {
      const current = audioRef.current;
      audioRef.current = null;
      if (current) {
        current.onended = null;
        current.onerror = null;
        current.pause();
      }
    },
    [],
  );

  return { playingKey, playWordAudio, stopWordAudio };
}
