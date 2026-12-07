/** サイドバー用。保存済み会話の一覧（id / タイトル / 更新時刻）。 */
import { withLoggedInUser } from "@/lib/auth/with-user";
import { listSessions } from "@/lib/store/db";

/** 会話一覧を JSON で返す。失敗しても HTML ではなく JSON を返す。 */
export async function GET() {
  const wrapped = await withLoggedInUser(async () => {
    try {
      const sessions = await listSessions();
      return { sessions };
    } catch (error) {
      const message = error instanceof Error ? error.message : "sessions の取得に失敗しました";
      return { sessions: [] as Awaited<ReturnType<typeof listSessions>>, error: message };
    }
  });
  if (!wrapped.ok) return wrapped.response;
  return Response.json(wrapped.result);
}
