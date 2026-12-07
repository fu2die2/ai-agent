/**
 * データログ画面用。保存先と件数、チャンクの中身（ベクトルは先頭だけ）を返す。
 */
import { withLoggedInUser } from "@/lib/auth/with-user";
import { getInspectSnapshot } from "@/lib/inspect/snapshot";

/** いま保持しているデータのスナップショットを JSON で返す。 */
export async function GET() {
  const wrapped = await withLoggedInUser(async () => getInspectSnapshot());
  if (!wrapped.ok) return wrapped.response;
  return Response.json(wrapped.result);
}
