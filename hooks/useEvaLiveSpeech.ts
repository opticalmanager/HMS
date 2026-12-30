"use client";

import * as React from "react";
import { LiveSpeech } from "@/lib/eva/live-speech";

/** The text is normally complete within half a second after the person stops. */
const FINISH_TIMEOUT_MS = 2500;

/**
 * Writes down what the person says while `useEvaAudioRecorder` records it. Pass `onSound` to
 * the recorder, call `start` before recording and `finish` once the recording is there.
 */
export function useEvaLiveSpeech(onText: (text: string) => void) {
  const liveRef = React.useRef<LiveSpeech | null>(null);
  const onTextRef = React.useRef(onText);
  React.useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  const cancel = React.useCallback(() => {
    liveRef.current?.cancel();
    liveRef.current = null;
  }, []);
  React.useEffect(() => cancel, [cancel]);

  const start = React.useCallback(
    (branchId: string | null) => {
      cancel();
      const live = new LiveSpeech((text) => {
        if (liveRef.current === live) onTextRef.current(text);
      });
      liveRef.current = live;
      void live.connect(branchId);
    },
    [cancel]
  );

  const onSound = React.useCallback((context: AudioContext, source: MediaStreamAudioSourceNode) => {
    void liveRef.current?.listen(context, source);
  }, []);

  /** Call right before the recorder stops, so that the last word is included. */
  const endSound = React.useCallback(async () => {
    await liveRef.current?.endSound();
  }, []);

  /** The complete text, or null when the recording has to be sent instead. */
  const finish = React.useCallback(async (): Promise<string | null> => {
    const live = liveRef.current;
    liveRef.current = null;
    return live ? live.finish(FINISH_TIMEOUT_MS) : null;
  }, []);

  return React.useMemo(
    () => ({ start, onSound, endSound, finish, cancel }),
    [start, onSound, endSound, finish, cancel]
  );
}
