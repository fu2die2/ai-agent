"use client";

import { useState } from "react";
import Link from "next/link";

type Props = {
  mode: "login" | "signup";
};

export function AuthForm({ mode }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(signup ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(json.error || "失敗しました");
        setBusy(false);
        return;
      }
      window.location.href = "/";
    } catch {
      setError("通信に失敗しました");
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center px-4">
      <form
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p className="text-[11px] tracking-[0.22em] text-slate-400 uppercase">MY HERO AGENT</p>
        <h1 className="mt-2 text-xl font-medium text-slate-900">
          {signup ? "アカウント作成" : "ログイン"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {signup ? "メールとパスワードで登録します" : "登録したメールで入ってください"}
        </p>
        <label className="mt-5 block text-xs text-slate-500">
          メール
          <input
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label className="mt-3 block text-xs text-slate-500">
          パスワード{signup ? "（8文字以上）" : ""}
          <input
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={signup ? "new-password" : "current-password"}
            required
          />
        </label>
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-lg bg-sky-600 px-3 py-2 text-sm text-white hover:bg-sky-700 disabled:opacity-60"
        >
          {busy ? "処理中…" : signup ? "登録する" : "ログイン"}
        </button>
        <p className="mt-4 text-center text-sm text-slate-500">
          {signup ? (
            <>
              既にアカウントがある場合は{" "}
              <Link className="text-sky-700" href="/login">
                ログイン
              </Link>
            </>
          ) : (
            <>
              初めての場合は{" "}
              <Link className="text-sky-700" href="/signup">
                新規登録
              </Link>
            </>
          )}
        </p>
      </form>
    </div>
  );
}
