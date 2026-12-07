import { cookies } from "next/headers";
import { encryptSecret } from "@/lib/auth/crypto";
import { requireSessionUser } from "@/lib/auth/user";
import { prisma } from "@/lib/prisma";
import { exchangeNotionCode, OAUTH_STATE_COOKIE } from "@/lib/notion/oauth";

export async function GET(request: Request) {
  const { user, response } = await requireSessionUser();
  if (!user) return response;

  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const error = url.searchParams.get("error");
  const settings = new URL("/settings", url.origin);

  const jar = await cookies();
  const expected = jar.get(OAUTH_STATE_COOKIE)?.value ?? "";
  jar.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });

  if (error) {
    settings.searchParams.set("notion", "denied");
    return Response.redirect(settings);
  }
  if (!code || !state || state !== expected) {
    settings.searchParams.set("notion", "invalid");
    return Response.redirect(settings);
  }

  try {
    const token = await exchangeNotionCode(code);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        notionAccessTokenEnc: encryptSecret(token.access_token),
        notionWorkspaceId: token.workspace_id ?? "",
        notionWorkspaceName: token.workspace_name ?? "",
      },
    });
    settings.searchParams.set("notion", "connected");
    return Response.redirect(settings);
  } catch {
    settings.searchParams.set("notion", "error");
    return Response.redirect(settings);
  }
}
