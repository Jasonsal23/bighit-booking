import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient } from "@/lib/supabase/server";
import { getAuthedBarber, AuthError } from "@/lib/auth";
import { broadcastPushNotification } from "@/lib/push";

// Any active barber can send an announcement to every device registered for
// their shop. Guard rails against accidental spam (double taps, runaway
// sending): a short per-barber cooldown and a per-barber daily cap.
const COOLDOWN_SECONDS = 60;
const DAILY_LIMIT_PER_BARBER = 5;
const MAX_BODY_LENGTH = 180; // roughly what fits on a lock screen

const bodySchema = z.object({
  body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
});

function errorResponse(err: unknown, fallback: string) {
  if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[announcements]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Recipient count (for the "Send to N people?" confirm) and recent history. */
export async function GET(request: Request) {
  try {
    const barber = await getAuthedBarber(request);
    const supabase = getServiceClient();

    const [{ count, error: countError }, { data: recent, error: recentError }] = await Promise.all([
      supabase.from("app_devices").select("id", { count: "exact", head: true }).eq("shop_id", barber.shop_id),
      supabase
        .from("announcements")
        .select("id, title, body, recipient_count, created_at, barbers(name)")
        .eq("shop_id", barber.shop_id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (countError) throw countError;
    if (recentError) throw recentError;

    return NextResponse.json({
      recipientCount: count ?? 0,
      maxBodyLength: MAX_BODY_LENGTH,
      recent: (recent ?? []).map((a) => {
        const b = a.barbers as { name: string } | { name: string }[] | null;
        return {
          id: a.id,
          title: a.title,
          body: a.body,
          recipientCount: a.recipient_count,
          createdAt: a.created_at,
          barberName: Array.isArray(b) ? b[0]?.name ?? null : b?.name ?? null,
        };
      }),
    });
  } catch (err) {
    return errorResponse(err, "Failed to load announcements");
  }
}

/** Sends an announcement to every registered device for the barber's shop. */
export async function POST(request: Request) {
  try {
    const barber = await getAuthedBarber(request);
    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: `Message is required and must be ${MAX_BODY_LENGTH} characters or less` },
        { status: 400 }
      );
    }

    const supabase = getServiceClient();

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: mine, error: mineError } = await supabase
      .from("announcements")
      .select("created_at")
      .eq("barber_id", barber.id)
      .gte("created_at", dayAgo)
      .order("created_at", { ascending: false });
    if (mineError) throw mineError;

    const last = mine?.[0]?.created_at ? new Date(mine[0].created_at).getTime() : 0;
    if (Date.now() - last < COOLDOWN_SECONDS * 1000) {
      return NextResponse.json(
        { error: "You just sent a message. Please wait a minute before sending another." },
        { status: 429 }
      );
    }
    if ((mine?.length ?? 0) >= DAILY_LIMIT_PER_BARBER) {
      return NextResponse.json(
        { error: `Daily limit reached (${DAILY_LIMIT_PER_BARBER} messages per barber per day).` },
        { status: 429 }
      );
    }

    const { data: devices, error: devicesError } = await supabase
      .from("app_devices")
      .select("push_token")
      .eq("shop_id", barber.shop_id);
    if (devicesError) throw devicesError;

    const title = `${barber.name} · Big Hit Barbershop`;
    const body = parsed.data.body;

    // Record first so the in-app banner shows it even if delivery is slow.
    const { data: announcement, error: insertError } = await supabase
      .from("announcements")
      .insert({
        shop_id: barber.shop_id,
        barber_id: barber.id,
        title,
        body,
        recipient_count: devices?.length ?? 0,
      })
      .select("id")
      .single();
    if (insertError) throw insertError;

    const result = await broadcastPushNotification(
      (devices ?? []).map((d) => d.push_token as string),
      title,
      body,
      { type: "announcement", announcementId: announcement.id }
    );

    if (result.deadTokens.length > 0) {
      await supabase.from("app_devices").delete().in("push_token", result.deadTokens);
    }
    await supabase.from("announcements").update({ recipient_count: result.sent }).eq("id", announcement.id);

    return NextResponse.json({ ok: true, sent: result.sent, failed: result.failed });
  } catch (err) {
    return errorResponse(err, "Failed to send announcement");
  }
}
