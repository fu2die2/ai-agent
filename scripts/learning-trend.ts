/**
 * 学習 DB へ今日のトレンドページを作る CLI。
 *
 *   npm run learning:trend
 */
import {
  notifyLearningTrendFailure,
  runLearningTrendJobBatch,
} from "../src/lib/jobs/learning-trend";

async function main() {
  try {
    const batch = await runLearningTrendJobBatch();
    for (const result of batch.results) {
      if (result.status === "skipped") {
        console.log("スキップ", result.userId ?? "", result.date, result.reason);
        continue;
      }
      console.log(
        "作成しました",
        result.userId ?? "",
        result.title,
        result.url,
        result.notified ? "LINE通知済み" : "LINE未設定",
      );
    }
    for (const item of batch.errors) {
      console.error("失敗", item.userId, item.error);
    }
    if (batch.errors.length > 0 && batch.results.length === 0) {
      process.exit(1);
    }
  } catch (error) {
    await notifyLearningTrendFailure(error).catch(() => undefined);
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
