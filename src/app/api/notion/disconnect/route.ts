import { requireSessionUser } from "@/lib/auth/user";
import { prisma } from "@/lib/prisma";

export async function POST() {
  const { user, response } = await requireSessionUser();
  if (!user) return response;

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        notionAccessTokenEnc: null,
        notionWorkspaceId: "",
        notionWorkspaceName: "",
        learningDatabaseId: "",
      },
    }),
    prisma.ragSource.deleteMany({ where: { userId: user.id } }),
    prisma.knowledgeChunk.deleteMany({ where: { userId: user.id } }),
  ]);

  return Response.json({ ok: true });
}
