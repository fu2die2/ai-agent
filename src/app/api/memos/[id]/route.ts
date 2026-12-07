/**
 * 個別メモの操作。
 * 画面の削除ボタンがここを叩く。
 */
import { withLoggedInUser } from "@/lib/auth/with-user";
import { deleteMemo } from "@/lib/store/memos";

/** URL の id のメモを消す。無いときは 404。 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!id) {
    return Response.json({ error: "id は必須です" }, { status: 400 });
  }
  const wrapped = await withLoggedInUser(async () => {
    const deleted = await deleteMemo(id);
    return { deleted, id };
  });
  if (!wrapped.ok) return wrapped.response;
  if (!wrapped.result.deleted) {
    return Response.json({ error: "memo not found" }, { status: 404 });
  }
  return Response.json({ deleted: true, id: wrapped.result.id });
}
