const EXPO_PUSH_API = "https://exp.host/--/api/v2/push/send";
const EXPO_BATCH_LIMIT = 100; // Expo accepts at most 100 messages per request

export const EXPO_PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[^\]]+\]$/;

export interface BroadcastResult {
  sent: number;
  failed: number;
  /** Tokens Expo says no longer exist (app deleted / notifications revoked). */
  deadTokens: string[];
}

/**
 * Sends the same notification to many devices, in batches of 100. Never
 * throws: a failed batch is counted as failed, so one bad request can't stop
 * the rest of the shop's customers from getting the message.
 */
export async function broadcastPushNotification(
  tokens: string[],
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<BroadcastResult> {
  const result: BroadcastResult = { sent: 0, failed: 0, deadTokens: [] };
  const valid = tokens.filter((t) => EXPO_PUSH_TOKEN_PATTERN.test(t));

  for (let i = 0; i < valid.length; i += EXPO_BATCH_LIMIT) {
    const batch = valid.slice(i, i + EXPO_BATCH_LIMIT);
    try {
      const res = await fetch(EXPO_PUSH_API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(batch.map((to) => ({ to, title, body, data, sound: "default" }))),
      });
      if (!res.ok) {
        console.error("[push] Expo batch returned", res.status, await res.text());
        result.failed += batch.length;
        continue;
      }
      const json = (await res.json()) as {
        data?: { status: "ok" | "error"; details?: { error?: string } }[];
      };
      (json.data ?? []).forEach((ticket, idx) => {
        if (ticket.status === "ok") {
          result.sent += 1;
        } else {
          result.failed += 1;
          if (ticket.details?.error === "DeviceNotRegistered") result.deadTokens.push(batch[idx]);
        }
      });
    } catch (err) {
      console.error("[push] batch failed", err);
      result.failed += batch.length;
    }
  }

  return result;
}

/**
 * Sends a native push notification via Expo's push service. Silently no-ops
 * on a missing/invalid-looking token instead of throwing — a push failing
 * should never block the API request that triggered it (booking, cancel).
 */
export async function sendPushNotification(
  token: string | null | undefined,
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<void> {
  if (!token || !token.startsWith("ExponentPushToken")) return;

  try {
    const res = await fetch(EXPO_PUSH_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ to: token, title, body, data, sound: "default" }),
    });
    if (!res.ok) {
      console.error("[push] Expo push API returned", res.status, await res.text());
    }
  } catch (err) {
    console.error("[push] failed to send", err);
  }
}
