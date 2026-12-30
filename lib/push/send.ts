/** Envio de Web Push (chaves VAPID guardadas em app_config, só acessíveis ao servidor). */
import "server-only";
import webpush from "web-push";
import type { DB } from "../types";

let vapid: { publicKey: string; privateKey: string } | null = null;

export async function vapidKeys(admin: DB) {
  if (vapid) return vapid;
  const { data } = await admin.from("app_config").select("key, value").in("key", ["vapid_public", "vapid_private"]);
  const get = (k: string) => (data ?? []).find((r) => r.key === k)?.value as string | undefined;
  const publicKey = get("vapid_public");
  const privateKey = get("vapid_private");
  if (!publicKey || !privateKey) throw new Error("Chaves VAPID em falta (app_config).");
  vapid = { publicKey, privateKey };
  return vapid;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

/** Envia a todas as subscrições do utilizador; apaga as que expiraram (404/410). */
export async function sendToUser(admin: DB, userId: string, payload: PushPayload): Promise<{ sent: number; removed: number; errors: string[] }> {
  const keys = await vapidKeys(admin);
  // a Apple recusa (403 BadJwtToken) um "subject" inválido: usa o endereço da app
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://app-saude-ruby.vercel.app", keys.publicKey, keys.privateKey);
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  let sent = 0;
  let removed = 0;
  const errors: string[] = [];
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: "normal" });
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode ?? 0;
      if (status === 404 || status === 410) {
        await admin.from("push_subscriptions").delete().eq("id", s.id);
        removed++;
      } else errors.push(`${status}: ${String((e as { body?: string }).body ?? (e as Error).message).slice(0, 160)}`);
    }
  }
  return { sent, removed, errors };
}
