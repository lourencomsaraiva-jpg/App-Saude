/** Regista os passos da ativação das notificações no telemóvel (para diagnóstico). */
import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const u = await getApiUser();
  if (!u) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const { step, message } = (await req.json().catch(() => ({}))) as { step?: string; message?: string };
  await u.supabase.from("push_debug").insert({ user_id: u.user.id, step: String(step ?? "?").slice(0, 60), message: message ? String(message).slice(0, 500) : null, user_agent: req.headers.get("user-agent")?.slice(0, 200) ?? null });
  return NextResponse.json({ ok: true });
}
