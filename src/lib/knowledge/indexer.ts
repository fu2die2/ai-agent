/**
 * Notion → チャンク → 埋め込み → knowledge_chunks への書き込み。
 *
 * 毎回 Notion を全文埋め込みすると遅いので、
 * last_edited_time から作った corpusHash が同じならスキップする。
 * 同時に複数検索が来ても embed が二重に走らないよう Promise をユーザー単位で共有する。
 */
import { createHash } from "crypto";
import { currentUserId } from "../auth/context";
import { hasGeminiKey } from "../ai/client";
import { prisma } from "../prisma";
import { chunkDocuments, embedTextForChunk } from "./chunk";
import { embedTexts } from "./embeddings";
import { hasNotionConfig } from "./notion-client";
import { fetchNotionDocs, notionCorpusHash } from "./notion";

/** 署名文字列を SHA-256 にして DB の corpusHash と比較できるようにする。 */
function hashSignature(signature: string) {
  return createHash("sha256").update(signature).digest("hex");
}

function ownerId() {
  return currentUserId() || "operator";
}

const indexing = new Map<string, Promise<{ indexed: boolean; count: number; model: string }>>();

/** Notion 取得から DB 書き込みまでの本体。ハッシュが同じなら何もしない。 */
async function indexNow(userId: string) {
  if (!hasNotionConfig()) {
    const count = await prisma.knowledgeChunk.count({ where: { userId } });
    if (count > 0) {
      const existing = await prisma.knowledgeChunk.findFirst({
        where: { userId },
        select: { model: true },
      });
      return { indexed: false, count, model: existing?.model ?? "cached" };
    }
    throw new Error(
      userId === "operator"
        ? "NOTION_TOKEN と NOTION_DATABASE_ID（任意で NOTION_DESIGN_DATABASE_ID）がありません。ローカルは .env.local、本番は Vercel の Environment Variables に入れて再デプロイしてください"
        : "Notion が未接続です。設定画面から接続してください",
    );
  }

  const fetched = await fetchNotionDocs();
  const docs = [...new Map(fetched.map((doc) => [doc.id, doc])).values()];
  if (docs.length === 0) {
    throw new Error("Notionから本文付きページを取得できませんでした");
  }

  const hash = hashSignature(`${userId}|${notionCorpusHash(docs)}`);
  const existing = await prisma.knowledgeChunk.findFirst({
    where: { userId },
    select: { corpusHash: true, model: true },
  });
  const count = await prisma.knowledgeChunk.count({ where: { userId } });
  if (count > 0 && existing?.corpusHash === hash) {
    return { indexed: false, count, model: existing.model };
  }

  const chunks = chunkDocuments(docs);
  let embeddings = chunks.map(() => [] as number[]);
  let model = "lexical";

  if (hasGeminiKey()) {
    const embedded = await embedTexts({
      texts: chunks.map(embedTextForChunk),
      titles: chunks.map((chunk) => chunk.title),
      taskType: "document",
    });
    embeddings = embedded.embeddings;
    model = embedded.model;
  }

  await prisma.$transaction(async (tx) => {
    await tx.knowledgeChunk.deleteMany({ where: { userId } });
    await tx.knowledgeChunk.createMany({
      data: chunks.map((chunk, index) => ({
        id: `${userId}:${chunk.id}`,
        userId,
        documentId: chunk.documentId,
        chunkIndex: chunk.chunkIndex,
        title: chunk.title,
        category: chunk.category,
        source: chunk.source,
        url: chunk.url,
        content: chunk.content,
        keywords: chunk.keywords.join(", "),
        embedding: embeddings[index],
        model,
        corpusHash: hash,
      })),
    });
  });

  return { indexed: true, count: chunks.length, model };
}

/** 検索前に呼ぶ。未作成・古ければ indexNow、実行中なら同じ Promise を待つ。 */
export async function ensureKnowledgeIndex() {
  const userId = ownerId();
  const running = indexing.get(userId);
  if (running) return running;
  const promise = indexNow(userId).finally(() => {
    indexing.delete(userId);
  });
  indexing.set(userId, promise);
  return promise;
}
