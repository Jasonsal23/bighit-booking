import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";

// Public: feeds the in-app announcement banner, so customers who turned
// notifications off still see the latest message from the owner. Each
// announcement shows until its expires_at (chosen when sending, or ended
// early by the owner). Weekly reminders are left out (they're not news).

export async function GET(request: Request) {
  const shopId = new URL(request.url).searchParams.get("shopId");
  if (!shopId) {
    return NextResponse.json({ error: "shopId is required" }, { status: 400 });
  }

  const now = new Date().toISOString();
  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("announcements")
    .select("id, title, body, created_at, expires_at")
    .eq("shop_id", shopId)
    .eq("kind", "manual")
    .gt("expires_at", now)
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
      expiresAt: data.expires_at,
    },
  });
}
