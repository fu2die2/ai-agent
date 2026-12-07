import { runWithContext } from "@/lib/auth/context";
import { isPaidSubscriber, notionTokenOf, requireSessionUser } from "@/lib/auth/user";
import { hasStripeConfig } from "@/lib/billing/stripe";
import { hasNotionOAuthConfig } from "@/lib/notion/oauth";
import { prisma } from "@/lib/prisma";
import { listNotionDatabases, listSearchPages } from "@/lib/knowledge/notion-write";

export async function GET() {
  const { user, response } = await requireSessionUser();
  if (!user) return response;

  const token = notionTokenOf(user);
  const sources = await prisma.ragSource.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
  });

  let databases: { id: string; title: string; url: string }[] = [];
  let pages: { id: string; title: string; url: string }[] = [];
  let notionError = "";

  if (token) {
    try {
      const listed = await runWithContext(
        { userId: user.id, notionAccessToken: token },
        async () => {
          const [dbs, pageList] = await Promise.all([
            listNotionDatabases(),
            listSearchPages(),
          ]);
          return { dbs, pageList };
        },
      );
      databases = listed.dbs.map((item) => ({
        id: item.id,
        title: item.title,
        url: item.url,
      }));
      pages = listed.pageList.slice(0, 80).map((item) => ({
        id: item.id,
        title: item.title,
        url: item.url,
      }));
    } catch (error) {
      notionError = error instanceof Error ? error.message : "Notion の一覧取得に失敗しました";
    }
  }

  return Response.json({
    email: user.email,
    notion: {
      oauthConfigured: hasNotionOAuthConfig(),
      connected: Boolean(token),
      workspaceName: user.notionWorkspaceName,
      error: notionError,
    },
    sources: sources.map((source) => ({
      id: source.id,
      kind: source.kind,
      notionId: source.notionId,
      title: source.title,
    })),
    available: { databases, pages },
    learningDatabaseId: user.learningDatabaseId,
    learningTheme: user.learningTheme,
    lineUserId: user.lineUserId,
    billing: {
      configured: hasStripeConfig(),
      status: user.subscriptionStatus,
      paid: isPaidSubscriber(user.subscriptionStatus),
    },
  });
}

export async function PATCH(request: Request) {
  const { user, response } = await requireSessionUser();
  if (!user) return response;

  const body = (await request.json()) as {
    learningDatabaseId?: string;
    learningTheme?: string;
    lineUserId?: string;
  };

  const data: { learningDatabaseId?: string; learningTheme?: string; lineUserId?: string } = {};
  if (typeof body.learningDatabaseId === "string") {
    data.learningDatabaseId = body.learningDatabaseId.trim();
  }
  if (typeof body.learningTheme === "string") {
    data.learningTheme = body.learningTheme.trim().slice(0, 400);
  }
  if (typeof body.lineUserId === "string") {
    data.lineUserId = body.lineUserId.trim();
  }

  await prisma.user.update({
    where: { id: user.id },
    data,
  });
  return Response.json({ ok: true });
}
