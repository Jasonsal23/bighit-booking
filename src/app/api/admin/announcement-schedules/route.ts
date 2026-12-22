import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient } from "@/lib/supabase/server";
import { AuthError } from "@/lib/auth";
import { getAuthedOwner, MAX_BODY_LENGTH } from "@/lib/announcements";

// Weekly reminders ("Don't forget to book!") the owner sets up in the app.
// Sent by /api/cron/announcements to devices that opted in to reminders.
const MAX_SCHEDULES = 5;

const createSchema = z.object({
  body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
  weekday: z.number().int().min(0).max(6),
  hour: z.number().int().min(0).max(23),
});

function errorResponse(err: unknown, fallback: string) {
  if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[announcement-schedules]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const owner = await getAuthedOwner(request);
    const { data, error } = await getServiceClient()
      .from("announcement_schedules")
      .select("id, body, weekday, hour, active, last_sent_at")
      .eq("shop_id", owner.shop_id)
      .order("weekday")
      .order("hour");
    if (error) throw error;
    return NextResponse.json({
      schedules: (data ?? []).map((s) => ({
        id: s.id,
        body: s.body,
        weekday: s.weekday,
        hour: s.hour,
        active: s.active,
        lastSentAt: s.last_sent_at,
      })),
    });
  } catch (err) {
    return errorResponse(err, "Failed to load weekly reminders");
  }
}

export async function POST(request: Request) {
  try {
    const owner = await getAuthedOwner(request);
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Message, day and time are required" }, { status: 400 });
    }

    const supabase = getServiceClient();
    const { count, error: countError } = await supabase
      .from("announcement_schedules")
      .select("id", { count: "exact", head: true })
      .eq("shop_id", owner.shop_id);
    if (countError) throw countError;
    if ((count ?? 0) >= MAX_SCHEDULES) {
      return NextResponse.json(
        { error: `You can have up to ${MAX_SCHEDULES} weekly reminders. Delete one first.` },
        { status: 400 }
      );
    }

    const { error } = await supabase.from("announcement_schedules").insert({
      shop_id: owner.shop_id,
      body: parsed.data.body,
      weekday: parsed.data.weekday,
      hour: parsed.data.hour,
    });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Failed to save weekly reminder");
  }
}
