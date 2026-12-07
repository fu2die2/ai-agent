/**
 * Notion アクセストークンなど、DB に置く秘密の暗号化。
 * AES-256-GCM。鍵は AUTH_SECRET の SHA-256。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { envExactOrPrefixed } from "@/lib/db-url";

function keyBytes() {
  const secret = envExactOrPrefixed("AUTH_SECRET");
  if (!secret) {
    throw new Error("AUTH_SECRET がありません。.env.local にランダムな文字列を入れてください");
  }
  return createHash("sha256").update(secret).digest();
}

/** 平文を enc:iv:tag:cipher のコロン区切りにする。 */
export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["enc", iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(":");
}

/** encryptSecret の逆。壊れている値は空文字。 */
export function decryptSecret(stored: string | null | undefined) {
  if (!stored) return "";
  const [prefix, ivB64, tagB64, dataB64] = stored.split(":");
  if (prefix !== "enc" || !ivB64 || !tagB64 || !dataB64) return "";
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}
