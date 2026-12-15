"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps["size"]>, string> = {
  sm: "h-8 w-8 rounded-lg",
  md: "h-9 w-9 rounded-lg",
  lg: "h-12 w-12 rounded-xl",
};

export function BrandLogo({ size = "sm", className }: BrandLogoProps) {
  return (
    <div
      className={cn(
        "overflow-hidden bg-white border border-slate-300 ring-1 ring-slate-900/5 shadow-xs shrink-0 flex items-center justify-center p-0.5",
        SIZE_CLASSES[size],
        className
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.png"
        alt="Clinix App Logo"
        className="h-full w-full object-contain"
      />
    </div>
  );
}
