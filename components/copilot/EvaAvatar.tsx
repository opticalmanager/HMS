"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type EvaAvatarState = "idle" | "listening" | "thinking" | "success";

export interface EvaAvatarProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl" | "hero";
  state?: EvaAvatarState;
  interactive?: boolean;
  showAura?: boolean;
  className?: string;
  alt?: string;
}

const SIZE_CLASSES: Record<NonNullable<EvaAvatarProps["size"]>, string> = {
  xs: "h-5 w-5",
  sm: "h-7 w-7",
  md: "h-9 w-9",
  lg: "h-12 w-12",
  xl: "h-16 w-16",
  hero: "h-20 w-20 sm:h-24 sm:w-24",
};

/**
 * Eva AI — State-reactive mascot avatar.
 * Lightweight transparent WebP (22 KB) with GPU-composited animations:
 * - idle: gentle float
 * - listening: voice glow rings + rhythmic bounce
 * - thinking: spinning orbital shimmer + breathe tilt
 * - success: happy bounce pop
 */
export function EvaAvatar({
  size = "md",
  state = "idle",
  interactive = true,
  showAura = false,
  className,
  alt = "Eva AI",
}: EvaAvatarProps) {
  const animClass =
    state === "listening"
      ? "eva-anim-listening"
      : state === "thinking"
      ? "eva-anim-thinking"
      : state === "success"
      ? "eva-anim-success"
      : "eva-anim-idle";

  return (
    <span
      className={cn(
        "relative inline-flex items-center justify-center shrink-0 select-none",
        SIZE_CLASSES[size],
        interactive &&
          "transition-transform duration-200 ease-out hover:scale-110 hover:-rotate-6 active:scale-95",
        className
      )}
    >
      {/* Ambient aura glow */}
      {(showAura || state !== "idle") && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 rounded-full blur-md transition-colors duration-300",
            state === "listening"
              ? "bg-rose-400/35"
              : state === "thinking"
              ? "bg-sky-400/45"
              : state === "success"
              ? "bg-emerald-400/40"
              : "bg-sky-400/25"
          )}
        />
      )}

      {/* Concentric listening rings */}
      {state === "listening" && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-400/70 eva-ring-pulse"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-violet-400/60 eva-ring-pulse-delayed"
          />
        </>
      )}

      {/* Spinning thinking orbital halo */}
      {state === "thinking" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1 rounded-full border-2 border-transparent border-t-sky-400 border-r-violet-400 eva-orbit-spin"
        />
      )}

      {/* Success ring */}
      {state === "success" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-0.5 rounded-full border-2 border-emerald-400/80 eva-ring-pulse"
        />
      )}

      <picture className="relative z-10 flex h-full w-full items-center justify-center">
        <source srcSet="/logos/eva-ai.webp" type="image/webp" />
        <img
          src="/logos/eva-ai.png"
          alt={alt}
          draggable={false}
          className={cn(
            "h-full w-full object-contain drop-shadow-[0_4px_10px_rgba(37,99,235,0.22)]",
            animClass
          )}
        />
      </picture>
    </span>
  );
}
