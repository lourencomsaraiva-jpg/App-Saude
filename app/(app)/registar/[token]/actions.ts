"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { addRecipe } from "../../actions";

/** Regista a refeição sugerida na notificação (uma só vez por notificação). */
export async function registerSuggestion(token: string): Promise<{ ok: boolean; message: string; already?: boolean }> {
  const { supabase } = await requireUser();
  const { data: s } = await supabase.from("push_suggestions").select("token, date, label, recipe_id, used_at").eq("token", token).maybeSingle();
  if (!s) return { ok: false, message: "Sugestão não encontrada." };
  if (s.used_at) return { ok: true, already: true, message: "Esta refeição já tinha sido registada." };
  // marca primeiro (evita registar duas vezes se a página abrir duas vezes)
  const startedAt = new Date().toISOString();
  const { data: claimed } = await supabase.from("push_suggestions").update({ used_at: startedAt }).eq("token", token).is("used_at", null).select("token");
  if (!claimed?.length) return { ok: true, already: true, message: "Esta refeição já tinha sido registada." };
  const r = await addRecipe(s.date, s.label, s.recipe_id, "1");
  if (!r.ok) {
    await supabase.from("push_suggestions").update({ used_at: null }).eq("token", token);
    return { ok: false, message: r.message ?? "Erro ao registar." };
  }
  const { data: items } = await supabase.from("meal_items").select("id, meals!inner(date, label)").eq("meals.date", s.date).eq("meals.label", s.label).gte("created_at", startedAt);
  await supabase.from("push_suggestions").update({ item_ids: (items ?? []).map((i) => i.id) }).eq("token", token);
  revalidatePath("/", "layout");
  return { ok: true, message: r.message ?? "Registado." };
}

/** Desfaz o registo feito a partir da notificação. */
export async function undoSuggestion(token: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireUser();
  const { data: s } = await supabase.from("push_suggestions").select("item_ids, date").eq("token", token).maybeSingle();
  const ids = (s?.item_ids ?? []) as string[];
  if (ids.length) await supabase.from("meal_items").delete().in("id", ids);
  // remove refeições que ficaram vazias
  const { data: empty } = s ? await supabase.from("meals").select("id, meal_items(id)").eq("date", s.date).is("photo_path", null) : { data: [] };
  for (const m of (empty ?? []) as Array<{ id: string; meal_items: unknown[] }>) if (!m.meal_items?.length) await supabase.from("meals").delete().eq("id", m.id);
  await supabase.from("push_suggestions").update({ used_at: null, item_ids: null }).eq("token", token);
  revalidatePath("/", "layout");
  return { ok: true, message: "Registo desfeito." };
}
