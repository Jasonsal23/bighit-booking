import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";

// Public: every owner announcement that hasn't expired (or been removed by
// the owner), newest first. Feeds the in-app notification bell list; the
// first item is also the Shop Update banner.
const MAX_ITEMS = 20;

export async function GET(request: Request) {
  const shopId = new URL(request.url).searchParams.get("shopId");
  if (!shopId) {
    return NextResponse.json({ error: "shopId is required" }, { status: 400 });
  }

  const { data, error } = await getServiceClient()
    .from("announcements")
    .select("id, title, body, created_at, expires_at")
    .eq("shop_id", shopId)
    .eq("kind", "manual")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(MAX_ITEMS);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    announcements: (data ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      createdAt: a.created_at,
      expiresAt: a.expires_at,
    })),
  });
}
