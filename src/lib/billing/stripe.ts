/**
 * 定時学習投稿の有料サブスク。キーが無ければ画面は未設定扱い。
 */
import Stripe from "stripe";
import { envExactOrPrefixed } from "@/lib/db-url";

export function stripeSecretKey() {
  return envExactOrPrefixed("STRIPE_SECRET_KEY");
}

export function stripePriceId() {
  return envExactOrPrefixed("STRIPE_PRICE_ID");
}

export function stripeWebhookSecret() {
  return envExactOrPrefixed("STRIPE_WEBHOOK_SECRET");
}

export function hasStripeConfig() {
  return Boolean(stripeSecretKey() && stripePriceId());
}

export function getStripe() {
  const key = stripeSecretKey();
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY がありません");
  }
  return new Stripe(key);
}
