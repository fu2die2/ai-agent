import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { requireSessionUser } from "@/lib/auth/user";
import { hasNotionOAuthConfig, notionAuthorizeUrl, OAUTH_STATE_COOKIE } from "@/lib/notion/oauth";

export async function GET() {
  const { user, response } = await requireSessionUser();
  if (!user) return response;

  if (!hasNotionOAuthConfig()) {
    return Response.json(
      { error: "NOTION_OAUTH_CLIENT_ID / NOTION_OAUTH_CLIENT_SECRET がありません" },
      { status: 500 },
    );
  }

  const state = randomBytes(16).toString("hex");
  const jar = await cookies();
  jar.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  });
  return Response.redirect(notionAuthorizeUrl(state));
}
