/**
 * Notion を正本としてページ本文を取る。
 *
 * 新しい Notion API では「データベース」の中に data source があり、
 * 行の一覧は databases.query ではなく dataSources.query。
 * 本文はページ ID に対する blocks.children（入れ子ブロックは再帰）。
 *
 * 必要な環境変数: NOTION_TOKEN, NOTION_DATABASE_ID（社内文書）
 * 任意: NOTION_DESIGN_DATABASE_ID（設計書。指定すると RAG に含める）
 * トークンを入れたあとは開発サーバーの再起動が必要。
 */
import {
  Client,
  collectPaginatedAPI,
  isFullBlock,
  isFullPage,
  type BlockObjectResponse,
  type PageObjectResponse,
  type RichTextItemResponse,
} from "@notionhq/client";
import { getRequestContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import {
  getNotionClient,
  notionDatabaseId,
  notionDesignDatabaseId,
  notionPageUrl,
  notionRagDatabaseIds,
  resolveDataSourceId,
} from "./notion-client";
import type { KnowledgeDoc } from "./types";

/** rich_text 配列をプレーン文字列に連結する。 */
function richText(items: RichTextItemResponse[] | undefined) {
  return (items ?? []).map((item) => item.plain_text).join("");
}

/** タイトル・セレクト・リッチテキストなど、型の違うプロパティを文字列にする。 */
function propertyText(property: PageObjectResponse["properties"][string] | undefined) {
  if (!property) return "";
  switch (property.type) {
    case "title":
      return richText(property.title);
    case "rich_text":
      return richText(property.rich_text);
    case "select":
      return property.select?.name ?? "";
    case "multi_select":
      return property.multi_select.map((item) => item.name).join(", ");
    case "url":
      return property.url ?? "";
    case "number":
      return property.number == null ? "" : String(property.number);
    case "status":
      return property.status?.name ?? "";
    default:
      return "";
  }
}

/** プロパティ名の候補（日本語・英語）から最初に当たった列を返す。 */
function findProperty(
  properties: PageObjectResponse["properties"],
  candidates: string[],
) {
  const entries = Object.entries(properties);
  for (const name of candidates) {
    const exact = entries.find(([key]) => key === name);
    if (exact) return exact[1];
  }
  const lowered = candidates.map((name) => name.toLowerCase());
  const fuzzy = entries.find(([key]) =>
    lowered.some((name) => key.toLowerCase().includes(name)),
  );
  return fuzzy?.[1];
}

/** ページタイトル。title 型の列を優先し、無ければ「ページ名」など。 */
export function titleOf(page: PageObjectResponse) {
  const titled = Object.values(page.properties).find((property) => property.type === "title");
  const fromTitle = propertyText(titled);
  if (fromTitle.trim()) return fromTitle.trim();
  return propertyText(findProperty(page.properties, ["ページ名", "名前", "Name", "title"])) || "無題";
}

/** カンマ区切りのキーワード文字列を配列にする。 */
function keywordsOf(value: string) {
  return value
    .split(/[,、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** ブロック種別ごとの内側オブジェクトから rich_text を取り出す。 */
function blockRichText(block: BlockObjectResponse): RichTextItemResponse[] {
  const inner = block[block.type as keyof BlockObjectResponse];
  if (inner && typeof inner === "object" && "rich_text" in inner) {
    return (inner as { rich_text: RichTextItemResponse[] }).rich_text ?? [];
  }
  return [];
}

/** 子ブロックを全ページ分取る（100件超えてもカーソルで続ける）。 */
async function listChildBlocks(client: Client, blockId: string) {
  return collectPaginatedAPI(client.blocks.children.list, { block_id: blockId });
}

/** Notion ブロックをプレーンテキストへ。表は「セル / セル」の箇条書きにする。 */
async function blocksToText(client: Client, parentId: string): Promise<string> {
  const blocks = await listChildBlocks(client, parentId);
  const lines: string[] = [];

  for (const item of blocks) {
    if (!isFullBlock(item) || item.in_trash) continue;
    const text = richText(blockRichText(item)).trim();

    switch (item.type) {
      case "heading_1":
      case "heading_2":
      case "heading_3":
        if (text) lines.push(text, "");
        break;
      case "paragraph":
      case "quote":
      case "callout":
        if (text) lines.push(text, "");
        break;
      case "bulleted_list_item":
      case "numbered_list_item":
      case "to_do":
        if (text) lines.push(`- ${text}`);
        if (item.has_children) {
          const nested = await blocksToText(client, item.id);
          if (nested) lines.push(nested);
        }
        break;
      case "code":
        if (text) lines.push(text, "");
        break;
      case "table": {
        const rows = await listChildBlocks(client, item.id);
        for (const row of rows) {
          if (!isFullBlock(row) || row.type !== "table_row") continue;
          const cells = row.table_row.cells.map((cell) => richText(cell).trim()).filter(Boolean);
          if (cells.length) lines.push(`- ${cells.join(" / ")}`);
        }
        lines.push("");
        break;
      }
      case "column_list":
      case "column":
      case "toggle":
      case "synced_block": {
        if (text) lines.push(text);
        if (item.has_children) {
          const nested = await blocksToText(client, item.id);
          if (nested) lines.push(nested, "");
        }
        break;
      }
      case "divider":
        lines.push("");
        break;
      default:
        if (text) lines.push(text, "");
        if (item.has_children && item.type !== "child_page" && item.type !== "child_database") {
          const nested = await blocksToText(client, item.id);
          if (nested) lines.push(nested, "");
        }
    }
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** 1つの data source の全ページを KnowledgeDoc にする。 */
async function fetchDocsFromDataSource(
  client: Client,
  dataSourceId: string,
  corpusLabel: string,
): Promise<KnowledgeDoc[]> {
  const docs: KnowledgeDoc[] = [];
  let cursor: string | undefined;

  do {
    const response = await client.dataSources.query({
      data_source_id: dataSourceId,
      start_cursor: cursor,
      page_size: 100,
    });

    for (const item of response.results) {
      if (!isFullPage(item) || item.in_trash) continue;
      const body = await blocksToText(client, item.id);
      const extras = Object.entries(item.properties)
        .filter(([, property]) => property.type !== "title")
        .map(([name, property]) => {
          const value = propertyText(property);
          return value ? `${name}：${value}` : "";
        })
        .filter(Boolean)
        .join("\n");
      const content = [extras, body].filter(Boolean).join("\n\n");
      if (!content) continue;
      const category =
        propertyText(findProperty(item.properties, ["カテゴリ", "ジャンル", "category", "genre"])) ||
        corpusLabel;
      docs.push({
        id: item.id,
        title: titleOf(item),
        category,
        source: propertyText(findProperty(item.properties, ["出典", "source"])) || item.url,
        url: notionPageUrl(item.id, item.url),
        keywords: keywordsOf(propertyText(findProperty(item.properties, ["キーワード", "keywords", "tags"]))),
        content,
        lastEditedTime: item.last_edited_time,
      });
    }

    cursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
  } while (cursor);

  return docs;
}

async function pageAsDoc(
  client: Client,
  page: PageObjectResponse,
  corpusLabel: string,
): Promise<KnowledgeDoc | null> {
  const body = await blocksToText(client, page.id);
  const extras = Object.entries(page.properties)
    .filter(([, property]) => property.type !== "title")
    .map(([name, property]) => {
      const value = propertyText(property);
      return value ? `${name}：${value}` : "";
    })
    .filter(Boolean)
    .join("\n");
  const content = [extras, body].filter(Boolean).join("\n\n");
  if (!content) return null;
  const category =
    propertyText(findProperty(page.properties, ["カテゴリ", "ジャンル", "category", "genre"])) ||
    corpusLabel;
  return {
    id: page.id,
    title: titleOf(page),
    category,
    source: propertyText(findProperty(page.properties, ["出典", "source"])) || page.url,
    url: notionPageUrl(page.id, page.url),
    keywords: keywordsOf(propertyText(findProperty(page.properties, ["キーワード", "keywords", "tags"]))),
    content,
    lastEditedTime: page.last_edited_time,
  };
}

/** 選択したページとその子ページを再帰的に取る。 */
async function fetchDocsFromPageTree(
  client: Client,
  pageId: string,
  corpusLabel: string,
  visited = new Set<string>(),
): Promise<KnowledgeDoc[]> {
  if (visited.has(pageId)) return [];
  visited.add(pageId);
  const page = await client.pages.retrieve({ page_id: pageId });
  if (!isFullPage(page) || page.in_trash) return [];

  const docs: KnowledgeDoc[] = [];
  const doc = await pageAsDoc(client, page, corpusLabel);
  if (doc) docs.push(doc);

  const blocks = await listChildBlocks(client, pageId);
  for (const item of blocks) {
    if (!isFullBlock(item) || item.in_trash) continue;
    if (item.type === "child_page") {
      docs.push(...(await fetchDocsFromPageTree(client, item.id, corpusLabel, visited)));
    }
    if (item.type === "child_database") {
      const dataSourceId = await resolveDataSourceId(client, item.id);
      docs.push(...(await fetchDocsFromDataSource(client, dataSourceId, corpusLabel)));
    }
  }
  return docs;
}

async function fetchDocsFromSources(
  client: Client,
  sources: { kind: string; notionId: string; title: string }[],
): Promise<KnowledgeDoc[]> {
  const docs: KnowledgeDoc[] = [];
  const errors: string[] = [];
  for (const source of sources) {
    const label = source.title || "ナレッジ";
    try {
      if (source.kind === "page") {
        docs.push(...(await fetchDocsFromPageTree(client, source.notionId, label)));
        continue;
      }
      const dataSourceId = await resolveDataSourceId(client, source.notionId);
      docs.push(...(await fetchDocsFromDataSource(client, dataSourceId, label)));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${label}: ${message}`);
    }
  }
  if (docs.length === 0) {
    throw new Error(
      errors.length
        ? `RAG 対象から本文を取れませんでした。${errors.join(" / ")}`
        : "RAG 対象から本文付きページを取得できませんでした",
    );
  }
  return docs;
}

/** ユーザーの RAG 範囲、無ければオペレータの社内文書 + 設計書。 */
export async function fetchNotionDocs(): Promise<KnowledgeDoc[]> {
  const client = getNotionClient();
  const context = getRequestContext();

  if (context?.userId && context.userId !== "operator") {
    const sources = await prisma.ragSource.findMany({
      where: { userId: context.userId },
      orderBy: { createdAt: "asc" },
    });
    if (sources.length === 0) {
      throw new Error("RAG の対象が未選択です。設定画面でデータベースまたはページを選んでください");
    }
    return fetchDocsFromSources(client, sources);
  }

  const databaseIds = notionRagDatabaseIds();
  if (databaseIds.length === 0) {
    throw new Error("RAG 対象の Notion データベース ID がありません");
  }

  const docs: KnowledgeDoc[] = [];
  const designId = notionDesignDatabaseId();
  for (const databaseId of databaseIds) {
    const dataSourceId = await resolveDataSourceId(client, databaseId);
    const corpusLabel =
      designId && databaseId === designId
        ? "設計書"
        : databaseId === notionDatabaseId()
          ? "社内文書"
          : "ナレッジ";
    docs.push(...(await fetchDocsFromDataSource(client, dataSourceId, corpusLabel)));
  }
  return docs;
}

/** ページ ID と更新時刻だけを並べた署名。中身の再取得なしで「変わったか」を見る。 */
export function notionCorpusHash(docs: KnowledgeDoc[]) {
  const signature = docs
    .map((doc) => `${doc.id}:${doc.lastEditedTime}:${doc.url}`)
    .sort()
    .join("|");
  return signature;
}
