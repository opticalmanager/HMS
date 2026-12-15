"use client";

import * as React from "react";
import { toast } from "sonner";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaContextValue {
  canInstall: boolean;
  isStandalone: boolean;
  isOnline: boolean;
  triggerInstall: () => Promise<void>;
}

const PwaContext = React.createContext<PwaContextValue>({
  canInstall: false,
  isStandalone: false,
  isOnline: true,
  triggerInstall: async () => {},
});

export function usePwaInstall() {
  return React.useContext(PwaContext);
}

export function clearServiceWorkerCaches() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.controller?.postMessage({ type: "CLEAR_CACHES" });
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] =
    React.useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = React.useState(false);
  const [isOnline, setIsOnline] = React.useState(true);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    const standaloneMatch =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    void Promise.resolve().then(() => {
      setIsStandalone(standaloneMatch);
      setIsOnline(navigator.onLine);
    });

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      toast.success("Clinix HMS installed on your device.");
    };

    const handleOnline = () => {
      setIsOnline(true);
      toast.success("Back online — live clinic sync restored.");
    };

    const handleOffline = () => {
      setIsOnline(false);
      toast.warning("Connection lost — working in offline mode.");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const shouldEnableSw =
      process.env.NODE_ENV === "production" ||
      process.env.NEXT_PUBLIC_ENABLE_SW_DEV === "true";

    let refreshing = false;
    const handleControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    if ("serviceWorker" in navigator) {
      if (shouldEnableSw) {
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          handleControllerChange
        );
        navigator.serviceWorker
          .register("/sw.js", { scope: "/" })
          .then((registration) => {
            const promptUpdate = (worker: ServiceWorker) => {
              toast("New version of Clinix HMS is ready", {
                action: {
                  label: "Refresh",
                  onClick: () => worker.postMessage({ type: "SKIP_WAITING" }),
                },
                duration: 10000,
              });
            };

            if (registration.waiting) {
              promptUpdate(registration.waiting);
            }

            registration.addEventListener("updatefound", () => {
              const installing = registration.installing;
              if (!installing) return;
              installing.addEventListener("statechange", () => {
                if (
                  installing.state === "installed" &&
                  navigator.serviceWorker.controller
                ) {
                  promptUpdate(installing);
                }
              });
            });
          })
          .catch(() => {
            // Silently ignore SW registration errors in unsupported contexts
          });
      } else {
        // Keep Next.js dev HMR clean by removing any previously registered SW
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
      }
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          handleControllerChange
        );
      }
    };
  }, []);

  const triggerInstall = React.useCallback(async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
    } catch {
      // Ignore user cancel
    }
  }, [deferredPrompt]);

  const value = React.useMemo<PwaContextValue>(
    () => ({
      canInstall: Boolean(deferredPrompt) && !isStandalone,
      isStandalone,
      isOnline,
      triggerInstall,
    }),
    [deferredPrompt, isStandalone, isOnline, triggerInstall]
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}
