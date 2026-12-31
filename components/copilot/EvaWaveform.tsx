"use client";

import * as React from "react";
import { useEvaCommand } from "./EvaCommandProvider";
import { cn } from "@/lib/utils";

const BAR_COUNT = 24;

/** Shows the microphone level while EVA listens. The bars are moved without re-rendering. */
export function EvaWaveform({ className }: { className?: string }) {
  const { isRecording, analyserRef, isRecordingRef } = useEvaCommand();
  const barRefs = React.useRef<(HTMLSpanElement | null)[]>([]);
  const smoothedRef = React.useRef<number[]>(Array(BAR_COUNT).fill(0.14));

  React.useEffect(() => {
    if (!isRecording) return;
    let frame = 0;
    const half = BAR_COUNT / 2;
    let dataArr: Uint8Array<ArrayBuffer> | null = null;
    let timeArr: Uint8Array<ArrayBuffer> | null = null;

    const tick = (now: number) => {
      if (!isRecordingRef.current) return;
      const analyser = analyserRef.current;
      let rmsBoost = 0;
      if (analyser) {
        if (!dataArr || dataArr.length !== analyser.frequencyBinCount) {
          dataArr = new Uint8Array(analyser.frequencyBinCount);
        }
        if (!timeArr || timeArr.length !== analyser.fftSize) {
          timeArr = new Uint8Array(analyser.fftSize);
        }
        analyser.getByteFrequencyData(dataArr);
        analyser.getByteTimeDomainData(timeArr);
        let sumSq = 0;
        for (let j = 0; j < timeArr.length; j++) {
          const n = (timeArr[j] - 128) / 128;
          sumSq += n * n;
        }
        rmsBoost = Math.min(1, Math.sqrt(sumSq / timeArr.length) * 3.8);
      }

      const idleRipple = 0.06 + Math.sin(now * 0.006) * 0.05;
      for (let i = 0; i < half; i++) {
        const freqIdx = dataArr
          ? Math.min(dataArr.length - 1, Math.floor((i / half) * 18) + 1)
          : 0;
        const freqVal = dataArr ? (dataArr[freqIdx] || 0) / 255 : 0;
        const raw = Math.max(freqVal, rmsBoost * 0.9);
        const envelope = 0.5 + 0.5 * Math.cos((i / half) * (Math.PI / 2));
        const target = Math.max(
          0.16,
          Math.min(1, raw * 1.65 * envelope + Math.abs(idleRipple))
        );
        const leftIdx = half - 1 - i;
        const rightIdx = half + i;

        const prevL = smoothedRef.current[leftIdx] ?? 0.16;
        const prevR = smoothedRef.current[rightIdx] ?? 0.16;
        const nextL = prevL + (target - prevL) * (target > prevL ? 0.52 : 0.2);
        const nextR = prevR + (target - prevR) * (target > prevR ? 0.52 : 0.2);
        smoothedRef.current[leftIdx] = nextL;
        smoothedRef.current[rightIdx] = nextR;

        const leftEl = barRefs.current[leftIdx];
        const rightEl = barRefs.current[rightIdx];
        if (leftEl) leftEl.style.transform = `scaleY(${nextL.toFixed(3)})`;
        if (rightEl) rightEl.style.transform = `scaleY(${nextR.toFixed(3)})`;
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [isRecording, analyserRef, isRecordingRef]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative flex h-8 items-center justify-center gap-[3px] rounded-xl bg-slate-50 px-3 ring-1 ring-inset ring-sky-200/70",
        className
      )}
    >
      {Array.from({ length: BAR_COUNT }).map((_, i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          className="h-6 w-[3px] origin-center rounded-full bg-gradient-to-t from-[#2563EB] via-sky-400 to-indigo-500 will-change-transform"
          style={{ transform: "scaleY(0.14)" }}
        />
      ))}
    </div>
  );
}
