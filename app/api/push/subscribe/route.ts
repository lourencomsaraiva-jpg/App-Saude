/** Guarda (POST) ou remove (DELETE) a subscrição de notificações deste telemóvel. */
import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const u = await getApiUser();
  if (!u) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const sub = (await req.json().catch(() => null)) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return NextResponse.json({ error: "Subscrição inválida" }, { status: 400 });
  const { error } = await u.supabase
    .from("push_subscriptions")
    .upsert({ user_id: u.user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: req.headers.get("user-agent")?.slice(0, 200) ?? null }, { onConflict: "endpoint" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const u = await getApiUser();
  if (!u) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (endpoint) await u.supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return NextResponse.json({ ok: true });
}
