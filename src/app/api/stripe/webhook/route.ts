import type Stripe from "stripe";
import { getStripe, stripeWebhookSecret } from "@/lib/billing/stripe";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

async function applySubscription(subscription: Stripe.Subscription) {
  const userId =
    typeof subscription.metadata?.userId === "string" ? subscription.metadata.userId : "";
  const customerId = typeof subscription.customer === "string" ? subscription.customer : "";
  const user = userId
    ? await prisma.user.findUnique({ where: { id: userId } })
    : customerId
      ? await prisma.user.findUnique({ where: { stripeCustomerId: customerId } })
      : null;
  if (!user) return;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      stripeCustomerId: customerId || user.stripeCustomerId,
      stripeSubscriptionId: subscription.id,
      subscriptionStatus: subscription.status,
    },
  });
}

export async function POST(request: Request) {
  const secret = stripeWebhookSecret();
  if (!secret) {
    return Response.json({ error: "STRIPE_WEBHOOK_SECRET がありません" }, { status: 500 });
  }

  const body = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, secret);
  } catch {
    return Response.json({ error: "invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const subscriptionId =
      typeof session.subscription === "string" ? session.subscription : "";
    if (subscriptionId) {
      const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
      await applySubscription(subscription);
    }
  }

  if (
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted" ||
    event.type === "customer.subscription.created"
  ) {
    await applySubscription(event.data.object as Stripe.Subscription);
  }

  return Response.json({ received: true });
}
