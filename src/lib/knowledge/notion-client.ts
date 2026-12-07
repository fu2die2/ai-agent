/**
 * Notion SDK の接続だけを担う。
 * 読み取り（notion.ts）と書き込み（notion-write.ts）の両方から使う。
 * ここに他の knowledge モジュールを import しない（循環参照を防ぐ）。
 * ログイン中はユーザーの OAuth トークン、CLI は Internal Integration。
 */
import { Client, extractDatabaseId, isFullDataSource, isFullDatabase } from "@notionhq/client";
import { getRequestContext } from "@/lib/auth/context";

/** 接頭辞なし、または AI_AGENT_NOTION_TOKEN のように接頭辞付きの値を取る。 */
function envExactOrPrefixed(name: string) {
  const exact = process.env[name];
  if (exact) return exact;
  const suffix = `_${name}`;
  for (const [key, value] of Object.entries(process.env)) {
    if (value && key.endsWith(suffix)) return value;
  }
  return "";
}

/** Internal Integration のトークン。NOTION_API_KEY でも可。 */
function notionToken() {
  return envExactOrPrefixed("NOTION_TOKEN") || envExactOrPrefixed("NOTION_API_KEY");
}

/** 対象データベース ID。URL 貼り付けにも対応。 */
export function notionDatabaseId() {
  const raw = envExactOrPrefixed("NOTION_DATABASE_ID");
  return extractDatabaseId(raw) ?? raw.trim();
}

/** 設計書用データベース。RAG の2本目。 */
export function notionDesignDatabaseId() {
  const raw = envExactOrPrefixed("NOTION_DESIGN_DATABASE_ID");
  return extractDatabaseId(raw) ?? raw.trim();
}

/** 学習用データベース。RAG には含めない。 */
export function notionLearningDatabaseId() {
  const raw = envExactOrPrefixed("NOTION_LEARNING_DATABASE_ID");
  return extractDatabaseId(raw) ?? raw.trim();
}

/** RAG 対象のデータベース ID（社内文書 + 設計書）。重複は除く。 */
export function notionRagDatabaseIds() {
  const ids = [notionDatabaseId(), notionDesignDatabaseId()]
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

/** 書き込みに必要なトークンがあるか。ログイン中は OAuth、それ以外は Internal。 */
export function hasNotionToken() {
  const context = getRequestContext();
  if (context?.userId) return Boolean(context.notionAccessToken);
  return Boolean(notionToken());
}

/** 社内ナレッジ検索に必要なトークンがあるか。RAG 範囲はユーザー設定側で見る。 */
export function hasNotionConfig() {
  const context = getRequestContext();
  if (context?.userId) return Boolean(context.notionAccessToken);
  return Boolean(notionToken() && notionRagDatabaseIds().length > 0);
}

/**
 * Notion ページをブラウザで開く URL。
 * API が返す url を優先し、無いときはページ ID から組み立てる。
 */
export function notionPageUrl(pageId: string, pageUrl?: string) {
  if (pageUrl?.startsWith("http")) return pageUrl;
  const compact = pageId.replace(/-/g, "");
  return compact ? `https://www.notion.so/${compact}` : "";
}

/** 認証済み Notion SDK クライアント。書き込みはトークンだけあればよい。 */
export function getNotionClient() {
  const context = getRequestContext();
  if (context?.userId) {
    if (!context.notionAccessToken) {
      throw new Error("Notion が未接続です。設定画面から OAuth で接続してください");
    }
    return new Client({ auth: context.notionAccessToken });
  }
  if (!hasNotionToken()) {
    throw new Error(
      "NOTION_TOKEN がありません。ローカルは .env.local、本番は Vercel の Environment Variables に設定してください",
    );
  }
  return new Client({ auth: notionToken() });
}

/** データベース ID または data_source ID から、行一覧・作成に使う data_source_id を取る。 */
export async function resolveDataSourceId(client: Client, databaseId = notionDatabaseId()) {
  const id = extractDatabaseId(databaseId) ?? databaseId.trim();
  if (!id) {
    throw new Error("データベース ID が空です");
  }
  try {
    const dataSource = await client.dataSources.retrieve({ data_source_id: id });
    if (isFullDataSource(dataSource)) {
      return dataSource.id;
    }
  } catch {
    // コレクション（database）ID の可能性がある
  }
  const database = await client.databases.retrieve({ database_id: id });
  if (!isFullDatabase(database) || database.data_sources.length === 0) {
    throw new Error("Notionデータベースにデータソースがありません");
  }
  return database.data_sources[0].id;
}
