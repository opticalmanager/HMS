"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { Mic, MessageSquare, Maximize2, X, EyeOff } from "lucide-react";
import { EvaAvatar } from "./EvaAvatar";
import { useEvaAssistant } from "./EvaAssistantProvider";
import { cn } from "@/lib/utils";

type Corner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

const CORNER_CLASSES: Record<Corner, string> = {
  "bottom-right": "bottom-5 right-5",
  "bottom-left": "bottom-5 left-5 md:left-[256px]",
  "top-right": "top-16 right-5",
  "top-left": "top-16 left-5 md:left-[256px]",
};

const POPUP_ORIGIN_CLASSES: Record<Corner, string> = {
  "bottom-right": "bottom-16 right-0 origin-bottom-right",
  "bottom-left": "bottom-16 left-0 origin-bottom-left",
  "top-right": "top-16 right-0 origin-top-right",
  "top-left": "top-16 left-0 origin-top-left",
};

const HIDE_STORAGE_KEY = "eva_ai_launcher_hidden_v1";

/**
 * Checks whether an active element (focused input, open modal button, etc.)
 * overlaps the bounding rectangle of a candidate screen corner.
 */
function rectOverlapsCorner(rect: DOMRect, corner: Corner): boolean {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 20;
  const size = 76;

  let cx = vw - pad - size;
  let cy = vh - pad - size;
  if (corner === "bottom-left") {
    cx = vw >= 768 ? 256 : pad;
    cy = vh - pad - size;
  } else if (corner === "top-right") {
    cx = vw - pad - size;
    cy = 64;
  } else if (corner === "top-left") {
    cx = vw >= 768 ? 256 : pad;
    cy = 64;
  }

  return !(
    rect.right < cx - 8 ||
    rect.left > cx + size + 8 ||
    rect.bottom < cy - 8 ||
    rect.top > cy + size + 8
  );
}

function isInteractiveObstacle(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") {
    return true;
  }
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}

/**
 * EvaFloatingLauncher
 * - Renders on all CRM pages except the Eva AI workspace itself.
 * - Automatically dodges to an unobstructed viewport corner when forms/inputs/dialogs overlap it.
 * - Clicking opens a crisp quick-action menu (Dictate, Ask Eva AI, Open Full Workspace).
 */
export function EvaFloatingLauncher() {
  const router = useRouter();
  const pathname = usePathname();
  const { mode, setMode } = useEvaAssistant();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [corner, setCorner] = React.useState<Corner>("bottom-right");
  const [hiddenOverride, setHiddenOverride] = React.useState<boolean | null>(null);
  const storedHidden = React.useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("storage", onStoreChange);
      return () => window.removeEventListener("storage", onStoreChange);
    },
    () => {
      try {
        return window.localStorage.getItem(HIDE_STORAGE_KEY) === "1";
      } catch {
        return false;
      }
    },
    () => false
  );
  const hidden = hiddenOverride ?? storedHidden;
  const containerRef = React.useRef<HTMLDivElement>(null);

  const isCopilotPage =
    pathname === "/dashboard/copilot" ||
    pathname?.startsWith("/dashboard/copilot/") ||
    pathname === "/copilot";

  // Smart auto-dodge whenever user focuses form fields, scrolls, or interacts near Eva AI
  const evaluateBestCorner = React.useCallback(() => {
    if (menuOpen) return;
    const candidates: Corner[] = ["bottom-right", "bottom-left", "top-right", "top-left"];
    const activeEl = document.activeElement;
    const activeRect =
      activeEl && isInteractiveObstacle(activeEl) && !containerRef.current?.contains(activeEl)
        ? activeEl.getBoundingClientRect()
        : null;

    // Also inspect any open dialog/modal footer buttons
    const modalRects = Array.from(document.querySelectorAll('[role="dialog"] button[type="submit"], [role="dialog"] input'))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);

    const isBlocked = (c: Corner) => {
      if (activeRect && activeRect.width > 0 && rectOverlapsCorner(activeRect, c)) {
        return true;
      }
      if (modalRects.some((r) => rectOverlapsCorner(r, c))) {
        return true;
      }
      // Check sample point at center of candidate corner for other interactive elements
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const px = c.endsWith("right") ? vw - 48 : vw >= 768 ? 288 : 48;
      const py = c.startsWith("bottom") ? vh - 48 : 96;
      const stack = document.elementsFromPoint(px, py);
      return stack.some(
        (el) => !containerRef.current?.contains(el) && isInteractiveObstacle(el)
      );
    };

    if (!isBlocked(corner)) return;
    const safe = candidates.find((c) => !isBlocked(c));
    if (safe && safe !== corner) {
      setCorner(safe);
    }
  }, [corner, menuOpen]);

  React.useEffect(() => {
    if (isCopilotPage || hidden) return;
    const timer = window.setTimeout(evaluateBestCorner, 250);
    const onFocus = () => window.setTimeout(evaluateBestCorner, 80);
    const onResize = () => window.setTimeout(evaluateBestCorner, 120);
    window.addEventListener("focusin", onFocus);
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("resize", onResize);
    };
  }, [isCopilotPage, hidden, evaluateBestCorner, pathname]);

  // Close menu on outside click or Escape
  React.useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (isCopilotPage || hidden || mode === "dictate" || mode === "chat") return null;

  const navigate = (href: string) => {
    setMenuOpen(false);
    router.push(href);
  };

  const openMode = (next: "dictate" | "chat") => {
    setMenuOpen(false);
    setMode(next);
  };

  const handleHide = () => {
    setMenuOpen(false);
    setHiddenOverride(true);
    try {
      window.localStorage.setItem(HIDE_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
  };

  return (
    <div
      ref={containerRef}
      data-eva-launcher
      className={cn(
        "fixed z-40 print:hidden transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        CORNER_CLASSES[corner]
      )}
    >
      {/* Quick-Action Popup Menu */}
      {menuOpen && (
        <div
          role="menu"
          aria-label="Eva AI Quick Actions"
          className={cn(
            "absolute w-56 overflow-hidden rounded-2xl border border-sky-200/80 bg-white/95 p-1.5 shadow-xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-150",
            POPUP_ORIGIN_CLASSES[corner]
          )}
        >
          <div className="flex items-center justify-between px-2.5 py-2 border-b border-slate-100 mb-1">
            <div className="flex items-center gap-2">
              <EvaAvatar size="xs" state="idle" interactive={false} />
              <div>
                <div className="text-xs font-bold text-slate-900 leading-none">Eva AI</div>
                <div className="text-[10px] text-slate-500 mt-0.5">Clinical Assistant</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="Close Eva AI menu"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => openMode("dictate")}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-sky-50 hover:text-blue-700 cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]">
              <Mic className="h-3.5 w-3.5" />
            </span>
            <div>
              <div>Dictate Note</div>
              <div className="text-[10px] font-normal text-slate-500">Live voice control &amp; fill</div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => openMode("chat")}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-violet-50 hover:text-violet-700 cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <MessageSquare className="h-3.5 w-3.5" />
            </span>
            <div>
              <div>Ask Eva AI</div>
              <div className="text-[10px] font-normal text-slate-500">In-page assistant chat</div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => navigate("/dashboard/copilot")}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <Maximize2 className="h-3.5 w-3.5" />
            </span>
            <div>
              <div>Open Full Workspace</div>
              <div className="text-[10px] font-normal text-slate-500">Full screen Eva AI desk</div>
            </div>
          </button>

          <div className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              onClick={handleHide}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[10px] font-medium text-slate-400 hover:bg-slate-50 hover:text-slate-600 cursor-pointer"
            >
              <EyeOff className="h-3 w-3" />
              Hide floating button
            </button>
          </div>
        </div>
      )}

      {/* Floating Eva AI Mascot Trigger Button */}
      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label="Open Eva AI quick actions"
        title="Eva AI — Click for quick actions"
        className={cn(
          "group relative flex h-14 w-14 items-center justify-center rounded-full border border-sky-200/90 bg-white/95 shadow-[0_8px_28px_rgba(37,99,235,0.22)] backdrop-blur-md transition-all duration-200 hover:shadow-[0_12px_34px_rgba(37,99,235,0.34)] hover:border-sky-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer",
          menuOpen && "ring-4 ring-sky-400/25 border-sky-400"
        )}
      >
        <EvaAvatar
          size="lg"
          state={menuOpen ? "success" : "idle"}
          interactive={true}
          showAura={true}
        />
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white"
        />
      </button>
    </div>
  );
}
