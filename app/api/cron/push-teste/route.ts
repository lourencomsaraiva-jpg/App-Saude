/** Diagnóstico (CRON_SECRET): envia uma notificação de teste e devolve o resultado detalhado. */
import { NextResponse, type NextRequest } from "next/server";
import { resolveUser } from "@/lib/mcp/server";
import { sendToUser } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const db = createAdminClient();
  const userId = await resolveUser(db);
  if (!userId) return NextResponse.json({ error: "Utilizador não encontrado" }, { status: 500 });
  return NextResponse.json(await sendToUser(db, userId, { title: "✅ Notificações ativas", body: "É assim que vais receber os lembretes da app.", url: "/", tag: "teste" }));
}
