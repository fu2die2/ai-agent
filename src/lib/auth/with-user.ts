/**
 * Cookie のユーザーを検証し、Notion トークンを含む RequestContext で fn を実行する。
 */
import { runWithContext, type RequestContext } from "@/lib/auth/context";
import { notionTokenOf, requireSessionUser, unauthorized } from "@/lib/auth/user";
import type { User } from "@prisma/client";

export async function withLoggedInUser<T>(
  fn: (user: User, context: RequestContext) => Promise<T>,
) {
  const { user, response } = await requireSessionUser();
  if (!user || response) {
    return { ok: false as const, response: response ?? unauthorized() };
  }
  const context: RequestContext = {
    userId: user.id,
    email: user.email,
    notionAccessToken: notionTokenOf(user) || undefined,
    learningDatabaseId: user.learningDatabaseId,
    learningTheme: user.learningTheme,
    lineUserId: user.lineUserId,
  };
  const result = await runWithContext(context, () => fn(user, context));
  return { ok: true as const, result };
}
