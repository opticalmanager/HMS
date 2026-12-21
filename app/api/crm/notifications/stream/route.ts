import { type NextRequest } from "next/server";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { subscribeStaffNotifications } from "@/lib/realtime/notification-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    const encoder = new TextEncoder();
    let cleanup: (() => void) | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const sendEvent = (event: string, data: unknown) => {
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
          } catch {
            // Stream closed
          }
        };

        sendEvent("connected", { ok: true, userId: user.id });

        cleanup = subscribeStaffNotifications(clinicId, user.id, (notif) => {
          sendEvent("notification", notif);
        });

        heartbeatTimer = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: keep-alive\n\n`));
          } catch {
            // Stream closed
          }
        }, 25_000);

        request.signal.addEventListener("abort", () => {
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          cleanup?.();
          try {
            controller.close();
          } catch {
            // Already closed
          }
        });
      },
      cancel() {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        cleanup?.();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
