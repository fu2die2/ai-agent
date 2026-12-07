/**
 * エージェント実行の SSE エンドポイント。
 *
 * 計画・Tool・検証の途中経過を event: 名付きで流し、
 * AgentStudio が Execution Trace をリアルタイム更新する。
 * runtime は nodejs（Prisma / Notion SDK を使うため Edge にはしない）。
 */
import { runAgent } from "@/lib/agent/orchestrator";
import { runWithContext } from "@/lib/auth/context";
import { withLoggedInUser } from "@/lib/auth/with-user";
import type { AgentEvent } from "@/types/agent";

export const runtime = "nodejs";
export const maxDuration = 120;

/** message を受け取り、実行中イベントを SSE で流す。 */
export async function POST(request: Request) {
  const body = (await request.json()) as {
    sessionId?: string;
    message?: string;
  };
  const message = body.message?.trim();
  if (!message) {
    return Response.json({ error: "message は必須です" }, { status: 400 });
  }

  const auth = await withLoggedInUser(async (_user, context) => context);
  if (!auth.ok) return auth.response;
  const requestContext = auth.result;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: AgentEvent) => {
        controller.enqueue(
          encoder.encode(
            `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`,
          ),
        );
      };
      try {
        await runWithContext(requestContext, () =>
          runAgent({
            sessionId: body.sessionId || `session_${Date.now()}`,
            message,
            emit,
          }),
        );
      } catch (error) {
        const messageText = error instanceof Error ? error.message : "エージェント実行に失敗しました";
        emit({ type: "agent.error", data: { message: messageText } });
      } finally {
        try {
          controller.close();
        } catch {
          // クライアント切断後
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
