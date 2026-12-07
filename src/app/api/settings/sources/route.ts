import { extractDatabaseId, extractPageId } from "@notionhq/client";
import { requireSessionUser } from "@/lib/auth/user";
import { prisma } from "@/lib/prisma";

type SourceInput = { kind?: string; notionId?: string; title?: string };

function normalizeId(kind: string, raw: string) {
  const trimmed = raw.trim();
  if (kind === "database") {
    return extractDatabaseId(trimmed) ?? extractDatabaseId(`https://www.notion.so/${trimmed}`) ?? trimmed;
  }
  return extractPageId(trimmed) ?? extractPageId(`https://www.notion.so/${trimmed}`) ?? trimmed;
}

export async function PUT(request: Request) {
  const { user, response } = await requireSessionUser();
  if (!user) return response;

  const body = (await request.json()) as { sources?: SourceInput[] };
  const sources = (body.sources ?? [])
    .map((item) => {
      const kind = item.kind === "page" ? "page" : "database";
      const notionId = normalizeId(kind, String(item.notionId ?? ""));
      const title = String(item.title ?? "").trim() || notionId;
      return { kind, notionId, title };
    })
    .filter((item) => item.notionId);

  const unique = new Map<string, { kind: string; notionId: string; title: string }>();
  for (const source of sources) {
    unique.set(`${source.kind}:${source.notionId}`, source);
  }
  const next = [...unique.values()];

  await prisma.$transaction([
    prisma.ragSource.deleteMany({ where: { userId: user.id } }),
    ...next.map((source) =>
      prisma.ragSource.create({
        data: {
          userId: user.id,
          kind: source.kind,
          notionId: source.notionId,
          title: source.title,
        },
      }),
    ),
    prisma.knowledgeChunk.deleteMany({ where: { userId: user.id } }),
  ]);

  return Response.json({ ok: true, count: next.length });
}
