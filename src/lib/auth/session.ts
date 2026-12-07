/**
 * ログイン Cookie（JWT）。Edge の middleware からも検証できるよう jose を使う。
 */
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { envExactOrPrefixed } from "@/lib/db-url";

export const SESSION_COOKIE = "mha_session";

export type SessionPayload = {
  sub: string;
  email: string;
};

function secretKey() {
  const secret = envExactOrPrefixed("AUTH_SECRET");
  if (!secret) {
    throw new Error("AUTH_SECRET がありません。.env.local にランダムな文字列を入れてください");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload) {
  return new SignJWT({ email: payload.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    const sub = typeof payload.sub === "string" ? payload.sub : "";
    const email = typeof payload.email === "string" ? payload.email : "";
    if (!sub || !email) return null;
    return { sub, email };
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
}

/** App Router の cookies() からログインユーザーを取る。未ログインは null。 */
export async function getSessionPayload(): Promise<SessionPayload | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}
