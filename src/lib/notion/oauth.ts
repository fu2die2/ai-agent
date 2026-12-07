/**
 * Notion 公開 Integration の OAuth。
 * オペレータの Internal トークン（docs:sync）とは別。
 */
import { envExactOrPrefixed } from "@/lib/db-url";
import { appUrl } from "@/lib/auth/user";

export function notionOAuthClientId() {
  return envExactOrPrefixed("NOTION_OAUTH_CLIENT_ID");
}

export function notionOAuthClientSecret() {
  return envExactOrPrefixed("NOTION_OAUTH_CLIENT_SECRET");
}

export function notionOAuthRedirectUri() {
  return (
    envExactOrPrefixed("NOTION_OAUTH_REDIRECT_URI") ||
    `${appUrl()}/api/notion/callback`
  );
}

export const OAUTH_STATE_COOKIE = "mha_notion_oauth";

export function hasNotionOAuthConfig() {
  return Boolean(notionOAuthClientId() && notionOAuthClientSecret());
}

export function notionAuthorizeUrl(state: string) {
  const params = new URLSearchParams({
    client_id: notionOAuthClientId(),
    response_type: "code",
    owner: "user",
    redirect_uri: notionOAuthRedirectUri(),
    state,
  });
  return `https://api.notion.com/v1/oauth/authorize?${params.toString()}`;
}

export type NotionOAuthToken = {
  access_token: string;
  bot_id?: string;
  workspace_id?: string;
  workspace_name?: string;
};

export async function exchangeNotionCode(code: string): Promise<NotionOAuthToken> {
  const basic = Buffer.from(
    `${notionOAuthClientId()}:${notionOAuthClientSecret()}`,
  ).toString("base64");
  const response = await fetch("https://api.notion.com/v1/oauth/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      redirect_uri: notionOAuthRedirectUri(),
    }),
  });
  const json = (await response.json()) as NotionOAuthToken & { error?: string };
  if (!response.ok || !json.access_token) {
    throw new Error(json.error || `Notion OAuth に失敗しました (${response.status})`);
  }
  return json;
}
