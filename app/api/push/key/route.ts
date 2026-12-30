/** Chave pública VAPID (para o telemóvel subscrever as notificações). */
import { NextResponse } from "next/server";
import { getApiUser } from "@/lib/auth";
import { vapidKeys } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await getApiUser())) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const { publicKey } = await vapidKeys(createAdminClient());
  return NextResponse.json({ publicKey });
}
