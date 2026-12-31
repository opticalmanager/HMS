"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { ArrowRight, MessageSquareText, Mic, X, type LucideIcon } from "lucide-react";
import { EvaAvatar } from "./EvaAvatar";
import { isInEvaLayer } from "./EvaLayer";
import {
  evaStoreActions,
  useEvaMode,
  useEvaVoiceStatus,
  useEvaPendingClarification,
} from "@/lib/eva/eva-store";
import { cn } from "@/lib/utils";

const LAUNCHER_POS_STORAGE_KEY = "eva_ai_launcher_pos_v1";
const LAUNCHER_SIZE = 60;
const VIEWPORT_PAD = 12;
const MENU_WIDTH = 280;
const MENU_ORIGIN_CLASS = {
  "up-left": "bottom-[72px] origin-bottom-right",
  "up-right": "bottom-[72px] origin-bottom-left",
  "down-left": "top-[72px] origin-top-right",
  "down-right": "top-[72px] origin-top-left",
} as const;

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
 * - Clicking opens a menu with two large buttons (Dictate, Chat) and a link to EVA's page.
 */
export function EvaFloatingLauncher() {
  const router = useRouter();
  const pathname = usePathname();
  const mode = useEvaMode();
  const voiceStatus = useEvaVoiceStatus();
  const pendingClarification = useEvaPendingClarification();
  const { setMode } = evaStoreActions;
  const isOpdPage = pathname === "/opd" || Boolean(pathname?.startsWith("/opd/"));
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [dragPos, setDragPos] = React.useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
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

  // Global Keyboard Shortcuts: Alt+E toggles quick dictate, Escape closes active dock/chat
  React.useEffect(() => {
    if (isCopilotPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // This key press closed a pop-up, so Eva stays as it is.
        if (e.defaultPrevented && !isInEvaLayer(document.activeElement)) return;
        if (mode === "dictate" || mode === "chat") {
          setMode("closed");
        } else if (menuOpen) {
          setMenuOpen(false);
        }
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "e" || e.key === "E")) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
          return;
        }
        e.preventDefault();
        setMenuOpen(false);
        setMode(mode === "dictate" ? "closed" : "dictate");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCopilotPage, mode, menuOpen, setMode]);

  // Close menu on outside click or Escape
  React.useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menuRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
      setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // The first option takes the focus, so the menu also works from the keyboard
  React.useEffect(() => {
    if (menuOpen) menuRef.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [menuOpen]);

  if (isCopilotPage || mode === "dictate" || mode === "chat") return null;

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const current = items.findIndex((item) => item === document.activeElement);
    const next =
      e.key === "ArrowDown"
        ? (current + 1) % items.length
        : e.key === "ArrowUp"
        ? (current - 1 + items.length) % items.length
        : e.key === "Home"
        ? 0
        : e.key === "End"
        ? items.length - 1
        : null;
    if (next === null) {
      if (e.key === "Tab") setMenuOpen(false);
      return;
    }
    e.preventDefault();
    items[next]?.focus();
  };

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

  // Open towards the middle of the screen, and never past its edges, wherever the button is
  const menuPlace = (() => {
    if (!dragPos || typeof window === "undefined") {
      return { className: MENU_ORIGIN_CLASS["up-left"], left: LAUNCHER_SIZE - MENU_WIDTH };
    }
    const opensLeft = dragPos.x + LAUNCHER_SIZE / 2 > window.innerWidth / 2;
    const opensUp = dragPos.y + LAUNCHER_SIZE / 2 > window.innerHeight / 2;
    const wanted = opensLeft ? dragPos.x + LAUNCHER_SIZE - MENU_WIDTH : dragPos.x;
    const left = Math.max(
      VIEWPORT_PAD,
      Math.min(window.innerWidth - MENU_WIDTH - VIEWPORT_PAD, wanted)
    );
    return {
      className: MENU_ORIGIN_CLASS[`${opensUp ? "up" : "down"}-${opensLeft ? "left" : "right"}`],
      left: left - dragPos.x,
    };
  })();

  const statusRingClass = pendingClarification || voiceStatus === "needs_input"
    ? "bg-amber-500"
    : voiceStatus === "listening"
    ? "bg-rose-500 animate-pulse"
    : voiceStatus === "transcribing" || voiceStatus === "executing"
    ? "bg-indigo-500 animate-pulse"
    : "bg-emerald-500";

  const avatarVisualState =
    voiceStatus === "listening"
      ? "listening"
      : voiceStatus === "transcribing" || voiceStatus === "executing"
      ? "thinking"
      : "idle";

  return (
    <div
      ref={containerRef}
      data-eva-launcher
      style={dragPos ? { left: dragPos.x, top: dragPos.y } : undefined}
      className={cn(
        "fixed z-40 print:hidden",
        !dragPos && (isOpdPage ? "bottom-20 right-5" : "bottom-5 right-5"),
        isDragging && "scale-105 select-none"
      )}
    >
      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="EVA quick actions"
          onKeyDown={handleMenuKeyDown}
          style={{ left: menuPlace.left, width: MENU_WIDTH }}
          className={cn(
            "absolute flex flex-col gap-2 rounded-3xl border border-slate-200 bg-white p-2.5 shadow-[0_24px_60px_-12px_rgba(15,23,42,0.38)] animate-in fade-in zoom-in-95 duration-150 motion-reduce:animate-none",
            menuPlace.className
          )}
        >
          <MenuAction
            icon={Mic}
            label="Dictate"
            hint="Speak to fill forms"
            shortcut="Alt+E"
            className="bg-linear-to-r from-blue-600 to-blue-700 shadow-[0_8px_20px_-6px_rgba(37,99,235,0.6)] hover:from-blue-700 hover:to-blue-800 focus-visible:ring-blue-500"
            onClick={() => openMode("dictate")}
          />
          <MenuAction
            icon={MessageSquareText}
            label="Chat"
            hint="Type a question or a task"
            className="bg-linear-to-r from-violet-600 to-violet-700 shadow-[0_8px_20px_-6px_rgba(124,58,237,0.6)] hover:from-violet-700 hover:to-violet-800 focus-visible:ring-violet-500"
            onClick={() => openMode("chat")}
          />
          <button
            type="button"
            role="menuitem"
            onClick={() => navigate("/dashboard/copilot")}
            className="group/page flex h-11 cursor-pointer items-center justify-between rounded-2xl px-3.5 text-[13px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            Open EVA&apos;s full page
            <ArrowRight className="h-4 w-4 text-slate-500 transition-transform group-hover/page:translate-x-0.5" />
          </button>
        </div>
      )}

      {/* The EVA button (hold and drag to move) */}
      <button
        ref={triggerRef}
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
        aria-label={menuOpen ? "Close EVA quick actions" : "Open EVA quick actions"}
        title="EVA: click for Dictate and Chat, Alt+E to dictate, hold and drag to move"
        className={cn(
          "relative flex h-[60px] w-[60px] touch-none select-none items-center justify-center rounded-full bg-linear-to-br from-sky-400 via-blue-600 to-violet-600 p-[3px] shadow-[0_10px_28px_-4px_rgba(37,99,235,0.55)] transition-shadow duration-200 hover:shadow-[0_14px_36px_-4px_rgba(79,70,229,0.7)] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/50",
          isDragging ? "cursor-grabbing" : "cursor-pointer",
          menuOpen && "ring-4 ring-blue-500/25"
        )}
      >
        <span className="flex h-full w-full items-center justify-center rounded-full bg-white">
          <EvaAvatar size="lg" state={avatarVisualState} interactive={!isDragging} showAura />
        </span>
        {menuOpen ? (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white ring-2 ring-white"
          >
            <X className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "absolute right-0 top-0 h-3.5 w-3.5 rounded-full ring-2 ring-white",
              statusRingClass
            )}
          />
        )}
      </button>
    </div>
  );
}

function MenuAction({
  icon: Icon,
  label,
  hint,
  shortcut,
  className,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  shortcut?: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex h-16 cursor-pointer items-center gap-3 rounded-2xl px-3 text-left text-white transition-all duration-150 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        className
      )}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
        <Icon className="h-5 w-5" strokeWidth={2.25} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-5">{label}</span>
        <span className="block text-xs font-medium leading-4 text-white/90">{hint}</span>
      </span>
      {shortcut && (
        <kbd className="hidden rounded-md bg-white/20 px-1.5 py-0.5 font-sans text-[11px] font-semibold sm:block">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}
