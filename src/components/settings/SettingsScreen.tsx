"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

type Source = { kind: string; notionId: string; title: string };
type SettingsPayload = {
  email: string;
  notion: {
    oauthConfigured: boolean;
    connected: boolean;
    workspaceName: string;
    error: string;
  };
  sources: Source[];
  available: {
    databases: { id: string; title: string; url: string }[];
    pages: { id: string; title: string; url: string }[];
  };
  learningDatabaseId: string;
  learningTheme: string;
  lineUserId: string;
  billing: { configured: boolean; status: string; paid: boolean };
};

function keyOf(source: Source) {
  return `${source.kind}:${source.notionId}`;
}

export function SettingsScreen() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<Map<string, Source>>(new Map());
  const [learningDatabaseId, setLearningDatabaseId] = useState("");
  const [learningTheme, setLearningTheme] = useState("");
  const [lineUserId, setLineUserId] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/settings");
    if (!response.ok) {
      setError("設定を読めませんでした");
      return;
    }
    const json = (await response.json()) as SettingsPayload;
    setData(json);
    setSelected(new Map(json.sources.map((source) => [keyOf(source), source])));
    setLearningDatabaseId(json.learningDatabaseId);
    setLearningTheme(json.learningTheme ?? "");
    setLineUserId(json.lineUserId);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (source: Source) => {
    setSelected((current) => {
      const next = new Map(current);
      const key = keyOf(source);
      if (next.has(key)) next.delete(key);
      else next.set(key, source);
      return next;
    });
  };

  const selectedList = useMemo(() => [...selected.values()], [selected]);

  const saveSources = async () => {
    setBusy("sources");
    setError("");
    const response = await fetch("/api/settings/sources", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sources: selectedList }),
    });
    if (!response.ok) setError("RAG 範囲の保存に失敗しました");
    setBusy("");
    await load();
  };

  const savePrefs = async () => {
    setBusy("prefs");
    setError("");
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ learningDatabaseId, learningTheme, lineUserId }),
    });
    if (!response.ok) setError("保存に失敗しました");
    setBusy("");
    await load();
  };

  const checkout = async () => {
    setBusy("checkout");
    const response = await fetch("/api/billing/checkout", { method: "POST" });
    const json = (await response.json()) as { url?: string; error?: string };
    if (json.url) {
      window.location.href = json.url;
      return;
    }
    setError(json.error || "決済を開始できませんでした");
    setBusy("");
  };

  const portal = async () => {
    setBusy("portal");
    const response = await fetch("/api/billing/portal", { method: "POST" });
    const json = (await response.json()) as { url?: string; error?: string };
    if (json.url) {
      window.location.href = json.url;
      return;
    }
    setError(json.error || "ポータルを開けませんでした");
    setBusy("");
  };

  const disconnect = async () => {
    if (!window.confirm("Notion 連携を解除しますか？ RAG 範囲も消えます。")) return;
    setBusy("disconnect");
    await fetch("/api/notion/disconnect", { method: "POST" });
    setBusy("");
    await load();
  };

  if (!data) {
    return <p className="p-8 text-sm text-slate-500">読み込み中…</p>;
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-slate-400 uppercase">MY HERO AGENT</p>
          <h1 className="mt-1 text-xl font-medium text-slate-900">設定</h1>
          <p className="mt-1 text-sm text-slate-500">{data.email}</p>
        </div>
        <Link href="/" className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600">
          チャットへ戻る
        </Link>
      </div>

      {error ? <p className="mb-4 text-sm text-red-600">{error}</p> : null}

      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-medium text-slate-900">Notion 接続</h2>
        <p className="mt-1 text-sm text-slate-500">
          公開 Integration の OAuth で、あなたのワークスペースに接続します。オペレータの Internal トークンは docs:sync 専用です。
        </p>
        {data.notion.connected ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm text-emerald-700">
              接続済み {data.notion.workspaceName ? `· ${data.notion.workspaceName}` : ""}
            </span>
            <button
              type="button"
              onClick={() => void disconnect()}
              disabled={busy === "disconnect"}
              className="text-sm text-slate-500 underline"
            >
              解除
            </button>
          </div>
        ) : data.notion.oauthConfigured ? (
          <a
            href="/api/notion/connect"
            className="mt-3 inline-block rounded-lg bg-sky-600 px-4 py-2 text-sm text-white"
          >
            Notion と接続
          </a>
        ) : (
          <p className="mt-3 text-sm text-amber-700">
            NOTION_OAUTH_CLIENT_ID と NOTION_OAUTH_CLIENT_SECRET を環境変数に入れてください。
          </p>
        )}
        {data.notion.error ? <p className="mt-2 text-sm text-red-600">{data.notion.error}</p> : null}
      </section>

      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-medium text-slate-900">RAG の範囲</h2>
        <p className="mt-1 text-sm text-slate-500">
          検索対象にするデータベース、またはページツリーを選びます。ワークスペース全ページにはしません。
        </p>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <p className="text-xs tracking-wide text-slate-400 uppercase">データベース</p>
            <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">
              {data.available.databases.length === 0 ? (
                <li className="text-slate-400">候補がありません</li>
              ) : (
                data.available.databases.map((item) => {
                  const source: Source = { kind: "database", notionId: item.id, title: item.title };
                  return (
                    <li key={item.id}>
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={selected.has(keyOf(source))}
                          onChange={() => toggle(source)}
                        />
                        <span>{item.title || item.id}</span>
                      </label>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
          <div>
            <p className="text-xs tracking-wide text-slate-400 uppercase">ページ（配下も含む）</p>
            <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">
              {data.available.pages.length === 0 ? (
                <li className="text-slate-400">候補がありません</li>
              ) : (
                data.available.pages.map((item) => {
                  const source: Source = { kind: "page", notionId: item.id, title: item.title };
                  return (
                    <li key={item.id}>
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={selected.has(keyOf(source))}
                          onChange={() => toggle(source)}
                        />
                        <span>{item.title || item.id}</span>
                      </label>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void saveSources()}
          disabled={busy === "sources"}
          className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white"
        >
          {busy === "sources" ? "保存中…" : "RAG 範囲を保存"}
        </button>
      </section>

      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-medium text-slate-900">定時の学習投稿（有料）</h2>
        <p className="mt-1 text-sm text-slate-500">
          契約中のアカウントだけ、選んだ学習データベースへ 02:00 / 11:00 JST に記事を書きます。テーマはユーザーごとに変えられます。
        </p>
        <p className="mt-2 text-sm text-slate-600">
          状態: {data.billing.paid ? "契約中" : data.billing.status === "inactive" ? "未契約" : data.billing.status}
        </p>
        {!data.billing.configured ? (
          <p className="mt-2 text-sm text-amber-700">STRIPE_SECRET_KEY と STRIPE_PRICE_ID が未設定です。</p>
        ) : data.billing.paid ? (
          <button
            type="button"
            onClick={() => void portal()}
            disabled={busy === "portal"}
            className="mt-3 rounded-lg border border-slate-200 px-4 py-2 text-sm"
          >
            契約を管理
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void checkout()}
            disabled={busy === "checkout"}
            className="mt-3 rounded-lg bg-sky-600 px-4 py-2 text-sm text-white"
          >
            {busy === "checkout" ? "移動中…" : "定時投稿を申し込む"}
          </button>
        )}
        <label className="mt-4 block text-xs text-slate-500">
          テーマ（空ならソフトウェア・AI・Web の技術トレンド）
          <textarea
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            rows={3}
            maxLength={400}
            value={learningTheme}
            onChange={(event) => setLearningTheme(event.target.value)}
            placeholder="例: フロントエンドとアクセシビリティ / 自社の決済基盤 / Rust と組み込み"
          />
        </label>
        <label className="mt-4 block text-xs text-slate-500">
          学習データベース
          <select
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            value={learningDatabaseId}
            onChange={(event) => setLearningDatabaseId(event.target.value)}
          >
            <option value="">未選択</option>
            {data.available.databases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title || item.id}
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 block text-xs text-slate-500">
          LINE ユーザー ID（任意。同じ Messaging API ボットの友だち）
          <input
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            value={lineUserId}
            onChange={(event) => setLineUserId(event.target.value)}
            placeholder="U から始まる ID"
          />
        </label>
        <button
          type="button"
          onClick={() => void savePrefs()}
          disabled={busy === "prefs"}
          className="mt-3 rounded-lg border border-slate-200 px-4 py-2 text-sm"
        >
          {busy === "prefs" ? "保存中…" : "学習投稿の設定を保存"}
        </button>
      </section>
    </div>
  );
}
