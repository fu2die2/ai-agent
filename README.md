# Agent Studio (`ai-ajent`)

Next.js 16 で動く AI エージェントのポートフォリオ用 MVP です。ユーザー指示を Backend の Orchestrator が受け取り、許可された Tool だけを実行し、Verifier が結果を検証します。

モデルは Google Gemini（既定は `gemini-3.5-flash-lite`）です。混雑・上限・廃止モデルは次の候補へ切り替えます。

## できること

- チャット UI + Execution Trace
- SSE による実行状況のストリーミング
- Tool: `searchKnowledge`（社内文書DBと設計書DBをチャンクして検索） / `answerQuestion` / `calculate` / `saveMemo`
- Verifier による回答検証
- `GEMINI_API_KEY` がなくてもデモモードで Tool 実行を確認可能
- 毎日 2:00 と 11:00 JST に学習 DB へ技術トレンドを作成し LINE 通知（`npm run learning:trend`）

## 起動

```bash
cp .env.example .env.local
# Google AI Studio で無料の GEMINI_API_KEY を発行して入れる

npm run db:migrate
npm run knowledge:index
npm run dev
```

キーは [Google AI Studio](https://aistudio.google.com/apikey) から取得できます。メモは Prisma + PostgreSQL に保存します。ナレッジの正本は Notion の社内文書 DB（`NOTION_DATABASE_ID`）と設計書 DB（`NOTION_DESIGN_DATABASE_ID`）です。Integration トークンとデータベース ID を `.env.local` に入れ、対象 DB を Integration に接続してください。`npm run knowledge:index` で取得・チャンク・埋め込みします。未実行なら検索時に自動で取り込みます。Notion の更新は `last_edited_time` が変わったときだけ再インデックスします。

ブラウザで http://localhost:3000 を開きます。

例:

> 有給休暇は何日？ FY2025の売上と現金預金を調べて。
