import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient } from "@/lib/supabase/server";
import { AuthError } from "@/lib/auth";
import {
  BANNER_DURATIONS,
  bannerExpiresAt,
  broadcastToShop,
  getAuthedOwner,
  MAX_BODY_LENGTH,
} from "@/lib/announcements";

// The shop owner sends announcements to every device registered for the
// shop. A short cooldown guards against double taps.
const COOLDOWN_SECONDS = 60;

const bodySchema = z.object({
  body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
  // How long the in-app banner stays up (the push goes out either way).
  bannerDuration: z.enum(BANNER_DURATIONS).default("7d"),
});

function errorResponse(err: unknown, fallback: string) {
  if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[announcements]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Device counts (for "Send to N people?") and recent history. */
export async function GET(request: Request) {
  try {
    const owner = await getAuthedOwner(request);
    const supabase = getServiceClient();

    const [all, optedIn, recent] = await Promise.all([
      supabase.from("app_devices").select("id", { count: "exact", head: true }).eq("shop_id", owner.shop_id),
      supabase
        .from("app_devices")
        .select("id", { count: "exact", head: true })
        .eq("shop_id", owner.shop_id)
        .eq("reminders_opt_in", true),
      supabase
        .from("announcements")
        .select("id, kind, title, body, recipient_count, created_at, expires_at")
        .eq("shop_id", owner.shop_id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (all.error) throw all.error;
    if (optedIn.error) throw optedIn.error;
    if (recent.error) throw recent.error;

    return NextResponse.json({
      recipientCount: all.count ?? 0,
      remindersCount: optedIn.count ?? 0,
      maxBodyLength: MAX_BODY_LENGTH,
      recent: (recent.data ?? []).map((a) => ({
        id: a.id,
        kind: a.kind,
        title: a.title,
        body: a.body,
        recipientCount: a.recipient_count,
        createdAt: a.created_at,
        expiresAt: a.expires_at,
      })),
    });
  } catch (err) {
    return errorResponse(err, "Failed to load announcements");
  }
}

/** Sends an announcement to every registered device for the shop. */
export async function POST(request: Request) {
  try {
    const owner = await getAuthedOwner(request);
    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: `Message is required and must be ${MAX_BODY_LENGTH} characters or less` },
        { status: 400 }
      );
    }

    const supabase = getServiceClient();
    const { data: last, error: lastError } = await supabase
      .from("announcements")
      .select("created_at")
      .eq("shop_id", owner.shop_id)
      .eq("kind", "manual")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastError) throw lastError;
    if (last && Date.now() - new Date(last.created_at).getTime() < COOLDOWN_SECONDS * 1000) {
      return NextResponse.json(
        { error: "You just sent a message. Please wait a minute before sending another." },
        { status: 429 }
      );
    }

    const result = await broadcastToShop({
      shopId: owner.shop_id,
      body: parsed.data.body,
      kind: "manual",
      barberId: owner.id,
      remindersOnly: false,
      expiresAt: bannerExpiresAt(parsed.data.bannerDuration),
    });

    return NextResponse.json({ ok: true, sent: result.sent, failed: result.failed });
  } catch (err) {
    return errorResponse(err, "Failed to send announcement");
  }
}
