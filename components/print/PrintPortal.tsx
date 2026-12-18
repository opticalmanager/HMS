"use client";

import * as React from "react";
import { createPortal } from "react-dom";

interface PrintPortalProps {
  open: boolean;
  children: React.ReactNode;
}

/**
 * Renders print-only content directly under document.body (#crm-print-portal),
 * completely outside Radix Dialogs, transforms, and scroll containers so browser
 * Print Preview always paginates from (0, 0) at 1:1 scale without clipping.
 */
export function PrintPortal({ open, children }: PrintPortalProps) {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!open || !mounted || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div id="crm-print-portal" className="hidden print:block">
      {children}
    </div>,
    document.body
  );
}
