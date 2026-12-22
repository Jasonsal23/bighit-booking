import { NextResponse } from "next/server";
import { runAnnouncementSweep } from "@/lib/announcements";

/**
 * Sends due weekly reminders and come-back nudges. Hit by an external
 * scheduler every 15–60 minutes (same setup as /api/cron/reminders).
 * Protected by a shared secret since it's a public URL.
 */
export async function GET(request: Request) {
  const secret = new URL(request.url).searchParams.get("secret");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runAnnouncementSweep();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[cron/announcements] sweep failed", err);
    return NextResponse.json({ error: "Sweep failed" }, { status: 500 });
  }
}
