import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient } from "@/lib/supabase/server";
import { AuthError } from "@/lib/auth";
import { getAuthedOwner } from "@/lib/announcements";

const patchSchema = z.object({ active: z.boolean() });

function errorResponse(err: unknown, fallback: string) {
  if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[announcement-schedules]", err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Pause or resume a weekly reminder. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/announcement-schedules/[id]">) {
  try {
    const owner = await getAuthedOwner(request);
    const { id } = await ctx.params;
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "active is required" }, { status: 400 });

    const { data, error } = await getServiceClient()
      .from("announcement_schedules")
      .update({ active: parsed.data.active })
      .eq("id", id)
      .eq("shop_id", owner.shop_id)
      .select("id");
    if (error) throw error;
    if (!data?.length) return NextResponse.json({ error: "Reminder not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Failed to update weekly reminder");
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/admin/announcement-schedules/[id]">) {
  try {
    const owner = await getAuthedOwner(request);
    const { id } = await ctx.params;
    const { error } = await getServiceClient()
      .from("announcement_schedules")
      .delete()
      .eq("id", id)
      .eq("shop_id", owner.shop_id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Failed to delete weekly reminder");
  }
}
