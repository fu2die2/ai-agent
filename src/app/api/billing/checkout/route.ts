import { appUrl, isPaidSubscriber, requireSessionUser } from "@/lib/auth/user";
import { getStripe, hasStripeConfig, stripePriceId } from "@/lib/billing/stripe";
import { prisma } from "@/lib/prisma";

export async function POST() {
  const { user, response } = await requireSessionUser();
  if (!user) return response;
  if (!hasStripeConfig()) {
    return Response.json({ error: "Stripe が未設定です" }, { status: 500 });
  }
  if (isPaidSubscriber(user.subscriptionStatus)) {
    return Response.json({ error: "すでに契約中です" }, { status: 400 });
  }

  const stripe = getStripe();
  let customerId = user.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      metadata: { userId: user.id },
    });
    customerId = customer.id;
    await prisma.user.update({
      where: { id: user.id },
      data: { stripeCustomerId: customerId },
    });
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: stripePriceId(), quantity: 1 }],
    success_url: `${appUrl()}/settings?billing=success`,
    cancel_url: `${appUrl()}/settings?billing=cancel`,
    metadata: { userId: user.id },
    subscription_data: { metadata: { userId: user.id } },
  });

  if (!session.url) {
    return Response.json({ error: "Checkout URL を作れませんでした" }, { status: 500 });
  }
  return Response.json({ url: session.url });
}
