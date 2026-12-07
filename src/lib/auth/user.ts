/**
 * API ルート用。Cookie の JWT を検証し、必要なら Prisma の User を読む。
 */
import { NextResponse } from "next/server";
import { decryptSecret } from "@/lib/auth/crypto";
import { getSessionPayload } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

export function unauthorized() {
  return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
}

export async function getSessionUser() {
  const session = await getSessionPayload();
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.sub } });
  return user;
}

export async function requireSessionUser() {
  const user = await getSessionUser();
  if (!user) return { user: null, response: unauthorized() };
  return { user, response: null };
}

export function notionTokenOf(user: { notionAccessTokenEnc: string | null }) {
  return decryptSecret(user.notionAccessTokenEnc);
}

export function isPaidSubscriber(status: string) {
  return status === "active" || status === "trialing";
}

export function appUrl() {
  const fromEnv =
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
  return (fromEnv || "http://localhost:3000").replace(/\/$/, "");
}
