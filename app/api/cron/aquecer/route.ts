/**
 * Mantém a app "quente" (chamado de 5 em 5 min pelo pg_cron do Supabase durante o dia): evita o arranque a frio
 * do servidor da Vercel e a ligação nova ao Supabase (~2–3 s) quando abres a app. Só faz uma leitura mínima.
 */
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const t0 = performance.now();
  await createAdminClient().from("profile").select("id").limit(1);
  return NextResponse.json({ ok: true, ms: Math.round(performance.now() - t0) });
}
