import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient } from "@/lib/supabase/server";
import { EXPO_PUSH_TOKEN_PATTERN } from "@/lib/push";

// Public: the iOS app calls this once notifications are allowed (signed in or
// not) and again on every app open, so the device receives shop
// announcements and last_seen_at drives the come-back nudge.
// remindersOptIn is only sent when the customer changes their choice.
const bodySchema = z.object({
  shopId: z.uuid(),
  pushToken: z.string().regex(EXPO_PUSH_TOKEN_PATTERN),
  platform: z.enum(["ios", "android"]).optional(),
  remindersOptIn: z.boolean().optional(),
});

export async function POST(request: Request) {
  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "shopId and a valid pushToken are required" }, { status: 400 });
  }

  const { shopId, pushToken, platform, remindersOptIn } = parsed.data;
  const supabase = getServiceClient();
  const { error } = await supabase.from("app_devices").upsert(
    {
      shop_id: shopId,
      push_token: pushToken,
      platform: platform ?? null,
      last_seen_at: new Date().toISOString(),
      ...(remindersOptIn === undefined ? {} : { reminders_opt_in: remindersOptIn }),
    },
    { onConflict: "push_token" }
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
