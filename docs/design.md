# MY HERO AGENT 設計書

最終更新: 2026-12-08（Gemini の fetch failed をリトライ）

このページはアプリの設計正本です。実装を変えたら `docs/design.md` を直し、`npm run docs:sync` で設計書 Notion DB へ反映します。オペレータの Internal トークンで sync します。ユーザーの RAG は各自の選択範囲です。

## 1. 機能概要

MY HERO AGENT は、ログインしたユーザーが自分の Notion を検索・作成し、計算やメモも行う Web エージェントです。

- メール＋パスワードのログイン必須
- ユーザーごとの Notion 公開 Integration（OAuth）。オペレータの Internal トークンは `docs:sync` 専用
- 設定画面で RAG 範囲（データベース、またはページツリー）をユーザーが選ぶ。ワークスペース全ページは対象にしない
- チャット UI（履歴・Execution Trace・データログ）。会話・メモ・チャンクは userId で分割
- Gemini の function calling で Tool を選択・実行
- Verifier が最終回答を点検
- Notion へのページ作成・追記・DB プロパティ追加/削除
- 定時の学習投稿は Stripe サブスク契約者のみ。毎日 02:00 と 11:00 JST。テーマはユーザーが設定。LINE 通知は任意
- Stripe 未設定の開発環境では、従来どおりオペレータ env の学習 DB へ1件書く

## 2. システム構成

```mermaid
flowchart LR
  Browser["ブラウザ\nログイン / 設定 / チャット"]
  Next["Next.js App Router"]
  Gemini["Gemini API"]
  NotionOAuth["ユーザー Notion OAuth"]
  NotionOps["オペレータ Internal"]
  Stripe["Stripe"]
  PG["PostgreSQL\nusers / rag_sources / chat_sessions / memos / knowledge_chunks"]

  Browser -->|Cookie JWT| Next
  Next --> Gemini
  Next --> NotionOAuth
  Next --> NotionOps
  Next --> Stripe
  Next --> PG
  NotionOAuth -->|索引時| PG
```

主なコード:

- 認証: `src/lib/auth/` / `src/middleware.ts`
- 設定 UI: `src/components/settings/SettingsScreen.tsx`
- 実行: `src/lib/agent/orchestrator.ts` / `src/lib/agent/verifier.ts`
- Tool: `src/lib/tools/registry.ts`
- RAG: `src/lib/knowledge/`（RequestContext のトークンと rag_sources）
- 課金: `src/lib/billing/stripe.ts`
- 永続化: `src/lib/store/db.ts` / Prisma

## 3. 処理フロー

```mermaid
sequenceDiagram
  participant U as ユーザー
  participant UI as AgentStudio
  participant API as /api/agent/stream
  participant O as Orchestrator
  participant G as Gemini
  participant T as Tools
  participant V as Verifier

  U->>UI: ログイン後にメッセージ送信
  UI->>API: POST SSE（Cookie）
  API->>O: runAgent（userId + OAuth トークン）
  O->>G: 履歴 + Tool定義
  alt functionCall
    G-->>O: Tool名と引数
    O->>T: executeTool
    T-->>O: 結果
    O->>G: functionResponse
  else テキスト
    G-->>O: 回答案
  end
  O->>V: 検証
  V-->>O: passed / failed
  O-->>UI: agent.completed
```

1. 未ログインは `/login` へ
2. ユーザー入力をその人の `chat_sessions.payload.messages` に積む
3. Gemini が Tool を選ぶ（キー無しはデモプラン）
4. 許可リストの Tool だけ実行し、結果をモデルへ返す（最大 10 ラウンド）。Notion はユーザーの OAuth トークン
5. Verifier が不合格なら一度だけ書き直し
6. SSE と `ioLogs` に入出力を残す

## 4. ER図

```mermaid
erDiagram
  User {
    string id PK
    string email
    string passwordHash
    string notionAccessTokenEnc
    string notionWorkspaceName
    string learningDatabaseId
    string learningTheme
    string lineUserId
    string stripeCustomerId
    string stripeSubscriptionId
    string subscriptionStatus
  }
  RagSource {
    string id PK
    string userId FK
    string kind
    string notionId
    string title
  }
  ChatSession {
    string id PK
    string userId
    string title
    datetime updatedAt
    json payload
  }
  Memo {
    string id PK
    string userId
    string title
    string content
  }
  KnowledgeChunk {
    string id PK
    string userId
    string documentId
    int chunkIndex
    string title
    json embedding
    string corpusHash
  }
  User ||--o{ RagSource : selects
```

`payload` の主なキー: `messages`, `traces`, `toolExecutions`, `eventLog`, `ioLogs`, `lastAnswer`, `verification`

Notion トークンは AES-256-GCM で暗号化して `users.notionAccessTokenEnc` に置く。

## 5. 画面

- `/login` `/signup` 認証
- `/` チャット。左履歴、中央会話、右 Execution Trace。設定・ログアウト
- `/settings` Notion 接続、RAG 範囲、学習 DB、LINE ID、Stripe
- `/logs` データログ（自分のデータだけ）

## 6. API

ログイン必須（例外: 認証・Cron・Stripe Webhook）。

- `POST /api/auth/signup` `/api/auth/login` `/api/auth/logout` `GET /api/auth/me`
- `GET /api/notion/connect` `/api/notion/callback` `POST /api/notion/disconnect`
- `GET|PATCH /api/settings` `PUT /api/settings/sources`
- `POST /api/billing/checkout` `/api/billing/portal` `POST /api/stripe/webhook`
- `POST /api/agent/stream` SSE（`maxDuration` 120秒。Postgres は serverless 向けに `connection_limit=1`）
- `POST /api/agent/run` 同期実行
- `GET /api/sessions` `GET /api/sessions/:id`
- `GET|POST /api/memos` / `DELETE /api/memos/:id`
- `GET /api/inspect`
- `GET /api/tools`
- `GET|POST /api/cron/learning-trend` `Authorization: Bearer CRON_SECRET`

## 7. Tools

| 名前 | 役割 |
| --- | --- |
| searchKnowledge | ユーザーが選んだ Notion 範囲の RAG（読み取り） |
| answerQuestion | 一般事実。Gemini 検索 |
| calculate | 四則演算 |
| saveMemo | アプリ内メモ（自分の行だけ） |
| listNotionPages / listNotionDatabases | 接続ワークスペースの一覧 |
| createNotionPage / appendNotionPage | ページ作成・追記。Markdown（太字・コードブロック・ATX見出し。番号付きの直後の箇条書きは入れ子。裸URLと `[text](url)` はリンク）。学習DBへの新規作成は詳しく・実務レベル・長文可・コード解説付きがデフォルト |
| addNotionDatabaseProperty / removeNotionDatabaseProperty | DB 列の追加・削除 |

学習 DB へ `createNotionPage` するときは、ユーザー指定がなくても「詳しく」「実務レベルで」「長文でも可」「コード解説付き」で本文を書く。

## 7.1 学習DB定時トレンド

チャットの Orchestrator は使わない。`src/lib/jobs/learning-trend.ts` が Gemini Search でトピックを1件選び、長文を生成して学習 DB に作る。同一の JST 日付+時（例: `2026-11-19-02`）のプレフィックスがあるページがあれば skip。トピックはユーザーの `learningTheme` に沿う（空ならソフトウェア・AI・Web。オペレータフォールバックは `LEARNING_THEME`）。

Stripe が設定されているときは `subscriptionStatus` が active/trialing かつ学習 DB を選んだユーザーだけを回し、各ユーザーの OAuth トークンとテーマで書く。Stripe 未設定ならオペレータ env の1件（従来動作）。成功・失敗を LINE Messaging API の push で知らせる（ユーザーの `lineUserId` があればそちらへ）。

起動経路:

- Vercel Cron（`vercel.json`、毎日 UTC 17:00 と 02:00 = JST 2:00 と 11:00）
- GitHub Actions（Hobby の 10 秒制限の保険。同じ時刻。Stripe / DATABASE_URL が無いときはオペレータ env のみ）
- ローカル `npm run learning:trend`

## 8. RAG 詳細

1. ユーザーが選んだ DB（collection ID でも data_source ID でも可）、またはページとその子ページ／子 DB から本文取得。同じページは1件にまとめる
2. チャンク化して embedding（`gemini-embedding-001`）。キーが無ければ語句検索のみ
3. `knowledge_chunks` に `userId` 付きで保存。同じユーザーの `corpusHash` が同じなら再埋め込みしない
4. 検索はコサイン類似度 + 日本語の語句スコア。他ユーザーのチャンクは見ない

## 9. 環境

- `AUTH_SECRET` / `APP_URL`
- `GEMINI_API_KEY` / `GEMINI_MODEL`（未指定・廃止モデルは `gemini-3.5-flash-lite`。混雑時は `gemini-2.5-flash`。検索ツールの 404/429 は検索なし生成へ。`fetch failed` は短く再試行。GitHub Actions の定時ジョブも同じ既定モデル）
- オペレータ: `NOTION_TOKEN` / `NOTION_DATABASE_ID` / `NOTION_DESIGN_DATABASE_ID` / `NOTION_LEARNING_DATABASE_ID` / `LEARNING_THEME`（任意）
- ユーザー OAuth: `NOTION_OAUTH_CLIENT_ID` / `NOTION_OAUTH_CLIENT_SECRET` / `NOTION_OAUTH_REDIRECT_URI`
- Stripe: `STRIPE_SECRET_KEY` / `STRIPE_PRICE_ID` / `STRIPE_WEBHOOK_SECRET`
- `CRON_SECRET` / `LINE_CHANNEL_ACCESS_TOKEN` / `LINE_TO`
- `DATABASE_URL`（本番は Prisma Postgres。接頭辞 `AI_AGENT_*` も可）

## 10. 詳細設計の置き場

機能を足したら、この文書の該当節と上の図を更新する。個別の実装はコードを正とし、この文書は責務とデータの流れを書く。
