"use client";

import * as React from "react";
import { createPortal } from "react-dom";

export const EVA_LAYER_SELECTOR = "[data-eva-layer]";

/** Pressed parts of Eva. A dialog asks after the click, when the pressed button may be gone. */
const pressedInLayer = new WeakSet<EventTarget>();

/** True when a DOM event target belongs to Eva's own floating windows. */
export function isInEvaLayer(target: EventTarget | null | undefined): boolean {
  if (!(target instanceof Element)) return false;
  return pressedInLayer.has(target) || target.closest(EVA_LAYER_SELECTOR) !== null;
}

/** Eva's own menus are not a pop-up that she has to stay above. */
const OPEN_DIALOG_SELECTOR = '[role="dialog"][data-state="open"]:not([data-eva-menu])';

function subscribeToDialogs(onChange: () => void): () => void {
  // Dialogs are portalled straight into <body>, so watching its children is enough.
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}

export const isDialogOpen = () => document.querySelector(OPEN_DIALOG_SELECTOR) !== null;

/** Whether a pop-up is open on the page. */
export function useIsDialogOpen(): boolean {
  return React.useSyncExternalStore(
    subscribeToDialogs,
    isDialogOpen,
    () => false
  );
}

const noopSubscribe = () => () => {};

/**
 * Keeps Eva usable while a pop-up is open. A Radix dialog blocks clicks, focus and
 * scrolling everywhere outside itself. This layer sits above dialogs, turns clicks back
 * on, and stops focus and scroll events inside Eva from reaching the dialog's traps.
 * `DialogContent` ignores clicks that land in this layer, so the pop-up stays open.
 */
export function EvaLayer({ children }: { children: React.ReactNode }) {
  const isClient = React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  const layerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    // Registered when the app shell mounts, so before any dialog adds its own listeners.
    const onFocusChange = (e: FocusEvent) => {
      if (isInEvaLayer(e.target) || isInEvaLayer(e.relatedTarget)) e.stopImmediatePropagation();
    };
    const onPress = (e: Event) => {
      if (e.target) pressedInLayer.add(e.target);
    };
    const onScroll = (e: Event) => e.stopPropagation();

    document.addEventListener("focusin", onFocusChange);
    document.addEventListener("focusout", onFocusChange);
    layer.addEventListener("pointerdown", onPress, { capture: true });
    layer.addEventListener("wheel", onScroll, { passive: true });
    layer.addEventListener("touchmove", onScroll, { passive: true });
    return () => {
      document.removeEventListener("focusin", onFocusChange);
      document.removeEventListener("focusout", onFocusChange);
      layer.removeEventListener("pointerdown", onPress, { capture: true });
      layer.removeEventListener("wheel", onScroll);
      layer.removeEventListener("touchmove", onScroll);
    };
  }, [isClient]);

  if (!isClient) return null;

  return createPortal(
    // aria-live keeps the layer readable by screen readers while a dialog hides the page.
    <div
      ref={layerRef}
      data-eva-layer
      aria-live="off"
      className="pointer-events-auto relative z-[60] print:hidden"
    >
      {children}
    </div>,
    document.body
  );
}
