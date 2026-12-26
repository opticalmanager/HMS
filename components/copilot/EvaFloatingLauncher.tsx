"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { Mic, MessageSquare, Maximize2, X } from "lucide-react";
import { EvaAvatar } from "./EvaAvatar";
import { evaStoreActions, useEvaMode } from "@/lib/eva/eva-store";
import { cn } from "@/lib/utils";

const LAUNCHER_POS_STORAGE_KEY = "eva_ai_launcher_pos_v1";
const LAUNCHER_SIZE = 56;
const VIEWPORT_PAD = 12;
const DEFAULT_POPUP_ORIGIN_CLASS = "bottom-16 right-0 origin-bottom-right";

function clampLauncherPos(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.max(VIEWPORT_PAD, Math.min(window.innerWidth - LAUNCHER_SIZE - VIEWPORT_PAD, x)),
    y: Math.max(VIEWPORT_PAD, Math.min(window.innerHeight - LAUNCHER_SIZE - VIEWPORT_PAD, y)),
  };
}

/**
 * EvaFloatingLauncher
 * - Renders on all CRM pages except the Eva AI workspace itself.
 * - Fixed to the bottom-right corner by default; NEVER moves on its own.
 * - Users can hold & drag the button anywhere inside the viewport (persisted in localStorage).
 * - Clicking opens a crisp quick-action menu (Dictate, Ask Eva AI, Open Full Workspace).
 */
export function EvaFloatingLauncher() {
  const router = useRouter();
  const pathname = usePathname();
  const mode = useEvaMode();
  const { setMode } = evaStoreActions;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [dragPos, setDragPos] = React.useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const dragStateRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = React.useRef(false);

  // Restore saved drag position (clamped to current viewport) and clear legacy hide key
  React.useEffect(() => {
    let raf: number | null = null;
    try {
      window.localStorage.removeItem("eva_ai_launcher_hidden_v1");
      const raw = window.localStorage.getItem(LAUNCHER_POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          const clamped = clampLauncherPos(parsed.x, parsed.y);
          raf = window.requestAnimationFrame(() => setDragPos(clamped));
        }
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      if (raf !== null) window.cancelAnimationFrame(raf);
    };
  }, []);

  React.useEffect(() => {
    if (!dragPos) return;
    const onResize = () => {
      setDragPos((p) => {
        if (!p) return null;
        return clampLauncherPos(p.x, p.y);
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [dragPos]);

  const isCopilotPage =
    pathname === "/dashboard/copilot" ||
    pathname?.startsWith("/dashboard/copilot/") ||
    pathname === "/copilot";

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

  if (isCopilotPage || mode === "dictate" || mode === "chat") return null;

  const navigate = (href: string) => {
    setMenuOpen(false);
    router.push(href);
  };

  const openMode = (next: "dictate" | "chat") => {
    setMenuOpen(false);
    setMode(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    suppressClickRef.current = false;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.hypot(dx, dy) < 6) return;
    if (!ds.moved) {
      ds.moved = true;
      setMenuOpen(false);
      setIsDragging(true);
    }
    const clamped = clampLauncherPos(ds.origX + dx, ds.origY + dy);
    setDragPos(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (ds.moved) {
      suppressClickRef.current = true;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      const finalPos = clampLauncherPos(ds.origX + dx, ds.origY + dy);
      setDragPos(finalPos);
      try {
        window.localStorage.setItem(LAUNCHER_POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // ignore storage errors
      }
    }
    dragStateRef.current = null;
    setIsDragging(false);
  };

  // Pick popup menu opening quadrant so it never clips off-screen when dragged
  const dynamicPopupClass = (() => {
    if (!dragPos || typeof window === "undefined") return DEFAULT_POPUP_ORIGIN_CLASS;
    const openLeft = dragPos.x > window.innerWidth / 2;
    const openUp = dragPos.y > window.innerHeight / 2;
    if (openUp && openLeft) return "bottom-16 right-0 origin-bottom-right";
    if (openUp && !openLeft) return "bottom-16 left-0 origin-bottom-left";
    if (!openUp && openLeft) return "top-16 right-0 origin-top-right";
    return "top-16 left-0 origin-top-left";
  })();

  return (
    <div
      ref={containerRef}
      data-eva-launcher
      style={dragPos ? { left: dragPos.x, top: dragPos.y } : undefined}
      className={cn(
        "fixed z-40 print:hidden",
        !dragPos && "bottom-5 right-5",
        isDragging && "scale-105 select-none"
      )}
    >
      {/* Quick-Action Popup Menu */}
      {menuOpen && (
        <div
          role="menu"
          aria-label="Eva AI Quick Actions"
          className={cn(
            "absolute w-56 overflow-hidden rounded-2xl border border-sky-200/80 bg-white/95 p-1.5 shadow-xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-150",
            dynamicPopupClass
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
        </div>
      )}

      {/* Floating Eva AI Mascot Trigger Button (Hold & Drag to Move) */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          setMenuOpen((o) => !o);
        }}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label="Open Eva AI quick actions"
        title="Eva AI — Click for menu or hold & drag to move"
        className={cn(
          "group relative flex h-14 w-14 touch-none select-none items-center justify-center rounded-full border border-sky-200/90 bg-white/95 shadow-[0_8px_28px_rgba(37,99,235,0.22)] backdrop-blur-md transition-shadow duration-200 hover:shadow-[0_12px_34px_rgba(37,99,235,0.34)] hover:border-sky-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]",
          isDragging ? "cursor-grabbing shadow-[0_18px_42px_rgba(37,99,235,0.42)]" : "cursor-grab",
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
