import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:ring-offset-1",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[#2563EB] text-white shadow-2xs",
        secondary: "border-slate-200/90 bg-slate-100/90 text-slate-700",
        destructive: "border-rose-200/90 bg-rose-50 text-rose-700",
        outline: "border-slate-200/90 bg-white text-slate-700",
        success: "border-emerald-200/90 bg-emerald-50 text-emerald-700",
        warning: "border-amber-200/90 bg-amber-50 text-amber-700",
        danger: "border-rose-200/90 bg-rose-50 text-rose-700",
        info: "border-blue-200/90 bg-blue-50 text-blue-700",
        clinical: "border-teal-200/90 bg-teal-50 text-teal-700",
        billing: "border-indigo-200/90 bg-indigo-50 text-indigo-700",
        copilot: "border-violet-200/90 bg-violet-50 text-violet-700",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
