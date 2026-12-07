import { getSessionUser, isPaidSubscriber, notionTokenOf } from "@/lib/auth/user";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ user: null }, { status: 401 });
  }
  return Response.json({
    user: {
      email: user.email,
      notionConnected: Boolean(notionTokenOf(user)),
      notionWorkspaceName: user.notionWorkspaceName,
      paid: isPaidSubscriber(user.subscriptionStatus),
    },
  });
}
