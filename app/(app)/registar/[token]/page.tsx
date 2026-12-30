import { requireUser } from "@/lib/auth";
import { RegisterNow } from "./client";

export const dynamic = "force-dynamic";

/** Aberta a partir de uma notificação de refeição: regista a sugestão com um toque (e permite desfazer). */
export default async function RegistarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { supabase } = await requireUser();
  const { data: s } = await supabase.from("push_suggestions").select("label, recipes(name)").eq("token", token).maybeSingle();
  const name = (s?.recipes as unknown as { name: string } | null)?.name ?? "Refeição";
  return <RegisterNow token={token} name={s ? `${name} · ${s.label}` : "Sugestão não encontrada"} />;
}
