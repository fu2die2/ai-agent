/**
 * 学習 DB へ「今日の技術トレンド」ページを1件作るジョブ。
 * チャットの Orchestrator は使わず、Gemini 検索 → Notion 作成 → LINE 通知。
 * Stripe 契約中のユーザーを回し、未契約時のみオペレータ env にフォールバックする。
 */
import { getRequestContext, runWithContext } from "@/lib/auth/context";
import { decryptSecret } from "@/lib/auth/crypto";
import { generateSearchAnswer, hasGeminiKey } from "@/lib/ai/client";
import { hasStripeConfig } from "@/lib/billing/stripe";
import {
  createNotionPage,
  listNotionPages,
  resolveLearningDatabaseId,
} from "@/lib/knowledge/notion-write";
import { hasLineConfig, pushLineText } from "@/lib/notify/line";

export type LearningTrendResult =
  | { status: "skipped"; reason: string; date: string; userId?: string }
  | {
      status: "created";
      date: string;
      title: string;
      topic: string;
      pageId: string;
      url: string;
      notified: boolean;
      userId?: string;
    };

export type LearningTrendBatch = {
  results: LearningTrendResult[];
  errors: { userId: string; error: string }[];
};

const DEFAULT_LEARNING_THEME =
  "ソフトウェア・AI・Web（フレームワークの新版、API、ランタイム、セキュリティ、開発者向けツール）";
const MAX_THEME_LENGTH = 400;

/** ユーザー設定 → オペレータ env → 既定の技術トレンド。 */
export function resolveLearningTheme() {
  const fromUser = getRequestContext()?.learningTheme?.trim();
  if (fromUser) return fromUser.slice(0, MAX_THEME_LENGTH);
  const fromEnv = process.env.LEARNING_THEME?.trim();
  if (fromEnv) return fromEnv.slice(0, MAX_THEME_LENGTH);
  return DEFAULT_LEARNING_THEME;
}

/** アジア/東京の当日を YYYY-MM-DD にする。 */
export function todayJst(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** アジア/東京の時（00〜23）。 */
export function jstHour(now = new Date()) {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    hour12: false,
    hourCycle: "h23",
  }).format(now);
  return hour.replace(/[^\d]/g, "").padStart(2, "0").slice(-2);
}

/** この実行枠。例: 2026-11-19-02 / 2026-11-19-11 */
export function runSlot(now = new Date()) {
  return `${todayJst(now)}-${jstHour(now)}`;
}

function parseJsonObject(text: string) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced?.[1] ?? trimmed).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("トピック選定の JSON を読めませんでした");
  }
  return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
}

function stripMarkdownFence(text: string) {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/);
  return (match?.[1] ?? trimmed).trim();
}

/** 既存タイトルとぶつからないトレンドを1件選ぶ。 */
async function pickTopic(existingTitles: string[], theme: string) {
  const listed = existingTitles.slice(0, 80).map((title) => `- ${title}`).join("\n") || "- （なし）";
  const result = await generateSearchAnswer(
    [
      `関心テーマ: ${theme}`,
      "直近1〜2週間の、このテーマに沿った動きを調べてください。テーマの外には出ないでください。",
      "既存の学習ページと重複しないトピックを1つだけ選んでください。",
      "実務で使える具体的なトピックを優先してください。",
      "出力は JSON のみ。キー: topic（短い日本語タイトル）, reason（選んだ理由）, summary（1行要約）。",
      "",
      "既存タイトル:",
      listed,
    ].join("\n"),
  );
  const parsed = parseJsonObject(result.text);
  const topic = String(parsed.topic ?? "").trim();
  const summary = String(parsed.summary ?? parsed.reason ?? "").trim();
  if (!topic) {
    throw new Error("トピック名を取得できませんでした");
  }
  const duplicate = existingTitles.some((title) => title.includes(topic));
  if (duplicate) {
    throw new Error(`既存ページと重複するトピックです: ${topic}`);
  }
  console.log("トピック選定", result.modelName, result.searched ? "search" : "no-search", theme, topic);
  return { topic, summary };
}

/** 学習 DB 向けの詳しく実務寄りの本文を生成する。 */
async function writeArticle(topic: string, theme: string) {
  const result = await generateSearchAnswer(
    [
      `関心テーマ: ${theme}`,
      `今回のトピック: ${topic}`,
      "日本語で、関心テーマの読者向けに実務レベルの解説ページを書いてください。",
      "条件（ユーザー指定がなくても必ず守る）:",
      "- 詳しく",
      "- 実務レベルで",
      "- 長文でも可（要約や箇条書きだけで終わらせない）",
      "- コード解説付き（動く最小例を言語名付きの Markdown フェンスで書き、直後に解説する）",
      "構成: 背景となぜ今トレンドか / 何が変わるか / 実務での使い方 / コード例と解説 / 注意点 / 参考リンク。",
      "参考リンクは必ず1行ずつ `- [タイトル](https://...)` にする。タイトルと URL を別の箇条書きに分けない。",
      "番号付きの項目の下に箇条書きを置くときは、2スペースでインデントする。番号は 1. 2. 3. と連番にする。",
      "Markdown 本文だけを返す。タイトル行はページタイトルと重複するので書かない。",
    ].join("\n"),
  );
  const content = stripMarkdownFence(result.text);
  if (content.length < 400) {
    throw new Error("生成本文が短すぎます");
  }
  console.log("本文生成", result.modelName, result.searched ? "search" : "no-search", `${content.length}字`);
  return content;
}

/** この時刻枠のページが無ければ学習 DB に1ページ作り、LINE へ通知する。 */
export async function runLearningTrendJob(options?: {
  userId?: string;
  lineUserId?: string;
}): Promise<LearningTrendResult> {
  const date = runSlot();
  if (!hasGeminiKey()) {
    throw new Error("GEMINI_API_KEY がありません");
  }

  const databaseId = await resolveLearningDatabaseId();
  const pages = await listNotionPages(undefined, databaseId);
  const existing = pages.find((page) => page.title.startsWith(date));
  if (existing) {
    return {
      status: "skipped",
      reason: `この時刻枠は作成済みです: ${existing.title}`,
      date,
      userId: options?.userId,
    };
  }

  const theme = resolveLearningTheme();
  const { topic, summary } = await pickTopic(pages.map((page) => page.title), theme);
  const content = await writeArticle(topic, theme);
  const title = `${date} ${topic}`.slice(0, 80);
  const page = await createNotionPage({
    title,
    content,
    category: "開発",
    keywords: `トレンド,${topic}`,
    databaseId,
  });

  let notified = false;
  const lineTarget = options?.lineUserId?.trim();
  if (lineTarget || hasLineConfig()) {
    await pushLineText(
      [
        "学習DBに今日のトレンドを書きました。",
        title,
        summary ? summary : "",
        page.url,
      ]
        .filter(Boolean)
        .join("\n"),
      lineTarget,
    );
    notified = true;
  }

  return {
    status: "created",
    date,
    title: page.title,
    topic,
    pageId: page.id,
    url: page.url,
    notified,
    userId: options?.userId,
  };
}

function isPaidSubscriber(status: string) {
  return status === "active" || status === "trialing";
}

/** 有料ユーザーを回す。Stripe 未設定なら従来どおりオペレータ1件。DB は有料パスだけ読む。 */
export async function runLearningTrendJobBatch(): Promise<LearningTrendBatch> {
  if (!hasStripeConfig()) {
    const result = await runLearningTrendJob({ userId: "operator" });
    return { results: [result], errors: [] };
  }

  const { prisma } = await import("@/lib/prisma");
  const users = await prisma.user.findMany({
    where: {
      notionAccessTokenEnc: { not: null },
      learningDatabaseId: { not: "" },
    },
  });
  const paid = users.filter((user) => isPaidSubscriber(user.subscriptionStatus));

  const results: LearningTrendResult[] = [];
  const errors: { userId: string; error: string }[] = [];

  if (paid.length === 0) {
    return {
      results: [
        {
          status: "skipped",
          reason: "契約中かつ学習DBを設定したユーザーがいません",
          date: runSlot(),
        },
      ],
      errors: [],
    };
  }

  for (const user of paid) {
    const token = decryptSecret(user.notionAccessTokenEnc);
    if (!token) {
      errors.push({ userId: user.id, error: "Notion トークンを復号できませんでした" });
      continue;
    }
    try {
      const result = await runWithContext(
        {
          userId: user.id,
          notionAccessToken: token,
          learningDatabaseId: user.learningDatabaseId,
          learningTheme: user.learningTheme,
          lineUserId: user.lineUserId,
        },
        () =>
          runLearningTrendJob({
            userId: user.id,
            lineUserId: user.lineUserId,
          }),
      );
      results.push(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ userId: user.id, error: message });
      try {
        await notifyLearningTrendFailure(error, user.lineUserId);
      } catch {
        // 失敗通知が送れなくても本体エラーは残す
      }
    }
  }

  return { results, errors };
}

/** ジョブ失敗を LINE に短く伝える。未設定なら何もしない。 */
export async function notifyLearningTrendFailure(error: unknown, lineUserId?: string) {
  const to = lineUserId?.trim();
  if (!to && !hasLineConfig()) return;
  const message = error instanceof Error ? error.message : String(error);
  await pushLineText(`学習DBの定時トレンド作成に失敗しました。\n${message.slice(0, 400)}`, to);
}
