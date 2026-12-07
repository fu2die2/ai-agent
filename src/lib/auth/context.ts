/**
 * 1リクエスト内の「いまのユーザー」と Notion トークン。
 * Tool / RAG は引数を増やさず、ここから読む。
 * SSE の ReadableStream では ALS が切れることがあるので、Promise 終了まで fallback も持つ。
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type RequestContext = {
  userId: string;
  email?: string;
  notionAccessToken?: string;
  learningDatabaseId?: string;
  learningTheme?: string;
  lineUserId?: string;
};

const storage = new AsyncLocalStorage<RequestContext>();
let fallback: RequestContext | undefined;

export function runWithContext<T>(context: RequestContext, fn: () => Promise<T>): Promise<T>;
export function runWithContext<T>(context: RequestContext, fn: () => T): T;
export function runWithContext<T>(context: RequestContext, fn: () => T | Promise<T>): T | Promise<T> {
  const previous = fallback;
  fallback = context;
  const restore = () => {
    fallback = previous;
  };
  try {
    const result = storage.run(context, () => {
      storage.enterWith(context);
      return fn();
    });
    if (result instanceof Promise) {
      return result.finally(restore);
    }
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

export function getRequestContext() {
  return storage.getStore() ?? fallback;
}

export function currentUserId() {
  return getRequestContext()?.userId ?? "";
}

export function requireUserId() {
  const userId = currentUserId();
  if (!userId) {
    throw new Error("ログインが必要です");
  }
  return userId;
}
