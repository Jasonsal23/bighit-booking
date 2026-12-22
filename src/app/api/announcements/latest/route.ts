import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";

// Public: feeds the in-app announcement banner, so customers who turned
// notifications off still see the latest message from the owner. Weekly
// reminders are left out on purpose (they're not news). Announcements older than
// BANNER_MAX_AGE_DAYS are treated as stale and not shown.
const BANNER_MAX_AGE_DAYS = 7;

export async function GET(request: Request) {
  const shopId = new URL(request.url).searchParams.get("shopId");
  if (!shopId) {
    return NextResponse.json({ error: "shopId is required" }, { status: 400 });
  }

  const since = new Date(Date.now() - BANNER_MAX_AGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("announcements")
    .select("id, title, body, created_at")
    .eq("shop_id", shopId)
    .eq("kind", "manual")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ announcement: null });

  return NextResponse.json({
    announcement: {
      id: data.id,
      title: data.title,
      body: data.body,
      createdAt: data.created_at,
    },
  });
}
