import { getLocale } from "next-intl/server";
import { prisma } from "@pointage/db";
import { can, TERMINAL_STATUSES } from "@pointage/shared";
import { errorText } from "@/lib/error-text";
import { canSeeSite, sessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const POLL_MS = 1500;
const MAX_MS = 15 * 60_000;

/**
 * Flux SSE d'avancement d'un document. Le statut est relu en base toutes les
 * 1,5 s : au volume visé (quelques dépôts par jour), pas besoin de pub/sub.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser();
  if (!user || !(can(user.role, "document:read") || can(user.role, "document:upload"))) {
    return new Response("accès refusé", { status: 403 });
  }
  const { id } = await params;
  const doc = await prisma.document.findUnique({ where: { id }, select: { siteId: true } });
  if (!doc || !canSeeSite(user, doc.siteId)) return new Response("introuvable", { status: 404 });

  const locale = await getLocale();
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let last = "";
      const started = Date.now();
      const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        controller.close();
      };
      req.signal.addEventListener("abort", close);

      const tick = async () => {
        if (closed) return;
        const d = await prisma.document
          .findUnique({ where: { id }, select: { status: true, error: true } })
          .catch(() => null);
        if (closed) return;
        if (!d) return close();
        const key = `${d.status}|${d.error ?? ""}`;
        if (key !== last) {
          last = key;
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ documentId: id, status: d.status, message: d.error ? errorText(locale, d.error) : undefined })}\n\n`,
            ),
          );
        } else {
          controller.enqueue(encoder.encode(": ping\n\n"));
        }
        if (TERMINAL_STATUSES.includes(d.status) || Date.now() - started > MAX_MS) return close();
        timer = setTimeout(tick, POLL_MS);
      };
      void tick();
    },
    cancel() {
      clearTimeout(timer);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
