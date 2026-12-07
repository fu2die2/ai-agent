/**
 * Notion の社内ページを取得し、チャンク化・埋め込みして Postgres に入れる CLI。
 *
 *   npm run knowledge:index
 *
 * オペレータの Internal トークン用。ユーザー分はチャット検索時に自動で走る。
 */
import { runWithContext } from "../src/lib/auth/context";
import { ensureKnowledgeIndex } from "../src/lib/knowledge/indexer";

async function main() {
  const result = await runWithContext({ userId: "operator" }, () => ensureKnowledgeIndex());
  console.log(
    result.indexed
      ? `RAGインデックスを作成しました: ${result.count} チャンク (${result.model})`
      : `既存インデックスを利用します: ${result.count} チャンク (${result.model})`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
