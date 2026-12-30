/** Envia uma notificação de teste para os telemóveis do utilizador. */
import { NextResponse } from "next/server";
import { getApiUser } from "@/lib/auth";
import { sendToUser } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST() {
  const u = await getApiUser();
  if (!u) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const r = await sendToUser(createAdminClient(), u.user.id, { title: "✅ Notificações ativas", body: "É assim que vais receber os lembretes da app.", url: "/", tag: "teste" });
  return NextResponse.json({ ok: r.sent > 0, ...r });
}
