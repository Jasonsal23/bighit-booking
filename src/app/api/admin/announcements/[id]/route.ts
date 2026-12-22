import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { AuthError } from "@/lib/auth";
import { getAuthedOwner } from "@/lib/announcements";

/** Owner ends an announcement's in-app banner early ("Remove banner"). */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/announcements/[id]">) {
  try {
    const owner = await getAuthedOwner(request);
    const { id } = await ctx.params;
    const { data, error } = await getServiceClient()
      .from("announcements")
      .update({ expires_at: new Date().toISOString() })
      .eq("id", id)
      .eq("shop_id", owner.shop_id)
      .select("id");
    if (error) throw error;
    if (!data?.length) return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[announcements]", err);
    return NextResponse.json({ error: "Failed to remove banner" }, { status: 500 });
  }
}
