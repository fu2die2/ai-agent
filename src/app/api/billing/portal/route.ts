import { appUrl, requireSessionUser } from "@/lib/auth/user";
import { getStripe, hasStripeConfig } from "@/lib/billing/stripe";

export async function POST() {
  const { user, response } = await requireSessionUser();
  if (!user) return response;
  if (!hasStripeConfig() || !user.stripeCustomerId) {
    return Response.json({ error: "契約情報がありません" }, { status: 400 });
  }

  const portal = await getStripe().billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${appUrl()}/settings`,
  });
  return Response.json({ url: portal.url });
}
