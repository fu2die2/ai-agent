/**
 * 1会話の全文を返す。
 * Next.js 16 では params が Promise なので await が必要。
 */
import { withLoggedInUser } from "@/lib/auth/with-user";
import { getSession } from "@/lib/store/db";

/** URL の id に対応する会話全文を返す。無ければ 404。 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const wrapped = await withLoggedInUser(async () => {
    try {
      const session = await getSession(id);
      if (!session) {
        return { status: 404 as const, body: { error: "session not found" } };
      }
      return { status: 200 as const, body: { session } };
    } catch (error) {
      const message = error instanceof Error ? error.message : "session の取得に失敗しました";
      return { status: 500 as const, body: { error: message } };
    }
  });
  if (!wrapped.ok) return wrapped.response;
  return Response.json(wrapped.result.body, { status: wrapped.result.status });
}
