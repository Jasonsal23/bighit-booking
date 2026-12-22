import { getServiceClient } from "@/lib/supabase/server";
import { getAuthedBarber, AuthError } from "@/lib/auth";
import { broadcastPushNotification } from "@/lib/push";
import type { Barber } from "@/lib/supabase/types";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const ANNOUNCEMENT_TITLE = "Big Hit Barbershop";
export const MAX_BODY_LENGTH = 180; // roughly what fits on a lock screen
export const SHOP_TIMEZONE = "America/Los_Angeles";

/** Days without opening the app before an opted-in device gets the nudge. */
export const COMEBACK_DAYS = 14;
export const COMEBACK_BODY = "Stay fresh so you don't have to get fresh ✂️ Tap to book your next cut.";
/** Only nudge during reasonable local hours, never in the middle of the night. */
const COMEBACK_HOURS = { start: 10, end: 19 }; // 10 AM to 6:59 PM shop time

/** How long an announcement's in-app banner stays up. */
export const BANNER_DURATIONS = ["today", "1d", "3d", "7d"] as const;
export type BannerDuration = (typeof BANNER_DURATIONS)[number];

/** When the banner should disappear; "today" means 11:59 PM shop time. */
export function bannerExpiresAt(duration: BannerDuration, now = new Date()): string {
  if (duration === "today") {
    const day = formatInTimeZone(now, SHOP_TIMEZONE, "yyyy-MM-dd");
    return fromZonedTime(`${day}T23:59:59`, SHOP_TIMEZONE).toISOString();
  }
  const days = { "1d": 1, "3d": 3, "7d": 7 }[duration];
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

/** Announcements and reminders are managed by the shop owner only. */
export async function getAuthedOwner(request: Request): Promise<Barber> {
  const barber = await getAuthedBarber(request);
  if (barber.role !== "owner") {
    throw new AuthError("Only the shop owner can manage announcements", 403);
  }
  return barber;
}

/** Current weekday (0 = Sunday) and hour in the shop's timezone. */
export function shopNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SHOP_TIMEZONE,
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekdayName = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekdayName);
  return { weekday, hour };
}

type Supabase = ReturnType<typeof getServiceClient>;

async function pruneDeadTokens(supabase: Supabase, deadTokens: string[]) {
  if (deadTokens.length > 0) {
    await supabase.from("app_devices").delete().in("push_token", deadTokens);
  }
}

/**
 * Broadcasts to a shop's devices, records it in announcements, and removes
 * tokens Expo says are gone. `remindersOnly` limits it to devices that opted
 * in to reminders (required by Apple for promotional pushes).
 */
export async function broadcastToShop(opts: {
  shopId: string;
  body: string;
  kind: "manual" | "weekly";
  barberId?: string | null;
  remindersOnly: boolean;
  /** End of the in-app banner (manual announcements only). */
  expiresAt?: string | null;
}) {
  const supabase = getServiceClient();

  let query = supabase.from("app_devices").select("push_token").eq("shop_id", opts.shopId);
  if (opts.remindersOnly) query = query.eq("reminders_opt_in", true);
  const { data: devices, error: devicesError } = await query;
  if (devicesError) throw devicesError;

  // Record first so the in-app banner shows it even if delivery is slow.
  const { data: announcement, error: insertError } = await supabase
    .from("announcements")
    .insert({
      shop_id: opts.shopId,
      barber_id: opts.barberId ?? null,
      kind: opts.kind,
      title: ANNOUNCEMENT_TITLE,
      body: opts.body,
      recipient_count: devices?.length ?? 0,
      expires_at: opts.expiresAt ?? null,
    })
    .select("id")
    .single();
  if (insertError) throw insertError;

  const result = await broadcastPushNotification(
    (devices ?? []).map((d) => d.push_token as string),
    ANNOUNCEMENT_TITLE,
    opts.body,
    { type: "announcement", announcementId: announcement.id }
  );

  await pruneDeadTokens(supabase, result.deadTokens);
  await supabase.from("announcements").update({ recipient_count: result.sent }).eq("id", announcement.id);

  return result;
}

interface SweepResult {
  weeklySent: number;
  comebackSent: number;
  errors: string[];
}

/**
 * Sends due weekly reminders and come-back nudges. Meant to be hit every
 * 15–60 minutes by the same external scheduler as /api/cron/reminders.
 * Idempotent: weekly schedules track last_sent_at and devices track
 * last_nudged_at, so extra runs never double-send.
 */
export async function runAnnouncementSweep(): Promise<SweepResult> {
  const supabase = getServiceClient();
  const now = new Date();
  const { weekday, hour } = shopNow(now);
  const result: SweepResult = { weeklySent: 0, comebackSent: 0, errors: [] };

  // Weekly reminders: due once the scheduled hour arrives on the scheduled
  // day. "At or after" (not "exactly") so a late or skipped cron run still
  // sends later that day. The 6-day guard stops a second send the same week.
  const sixDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString();
  const { data: schedules, error: schedError } = await supabase
    .from("announcement_schedules")
    .select("id, shop_id, body, hour, last_sent_at")
    .eq("active", true)
    .eq("weekday", weekday)
    .lte("hour", hour);
  if (schedError) result.errors.push(`schedules: ${schedError.message}`);

  for (const s of schedules ?? []) {
    if (s.last_sent_at && s.last_sent_at > sixDaysAgo) continue;
    // Claim it first so an overlapping run can't send it twice.
    const { data: claimed } = await supabase
      .from("announcement_schedules")
      .update({ last_sent_at: now.toISOString() })
      .eq("id", s.id)
      .or(`last_sent_at.is.null,last_sent_at.lte."${sixDaysAgo}"`)
      .select("id");
    if (!claimed?.length) continue;
    try {
      const r = await broadcastToShop({ shopId: s.shop_id, body: s.body, kind: "weekly", remindersOnly: true });
      result.weeklySent += r.sent;
    } catch (err) {
      result.errors.push(`weekly ${s.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Come-back nudge: opted-in devices that haven't opened the app in
  // COMEBACK_DAYS, at most once per absence (opening the app resets it).
  if (hour >= COMEBACK_HOURS.start && hour < COMEBACK_HOURS.end) {
    const cutoff = new Date(now.getTime() - COMEBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const { data: idle, error: idleError } = await supabase
      .from("app_devices")
      .select("id, push_token, last_seen_at, last_nudged_at")
      .eq("reminders_opt_in", true)
      .lt("last_seen_at", cutoff)
      .limit(1000);
    if (idleError) result.errors.push(`comeback: ${idleError.message}`);

    const due = (idle ?? []).filter((d) => !d.last_nudged_at || d.last_nudged_at < d.last_seen_at);
    if (due.length > 0) {
      await supabase
        .from("app_devices")
        .update({ last_nudged_at: now.toISOString() })
        .in("id", due.map((d) => d.id));
      const r = await broadcastPushNotification(
        due.map((d) => d.push_token as string),
        ANNOUNCEMENT_TITLE,
        COMEBACK_BODY,
        { type: "comeback" }
      );
      await pruneDeadTokens(supabase, r.deadTokens);
      result.comebackSent += r.sent;
    }
  }

  return result;
}
