/** Decide e envia as notificações da hora (chamado pelo cron de hora a hora). */
import "server-only";
import { randomBytes } from "node:crypto";
import { addDays, hourInTz, todayInTz } from "../calc/dates";
import { loadDays } from "../data/days";
import { loadSettings } from "../data/settings";
import { buildUsage } from "../food/rank";
import type { DB } from "../types";
import { decidePushes, type PushKind } from "./rules";
import { sendToUser } from "./send";

type Fav = { id: string; name: string; default_label: string | null; created_at: string; recipe_items: Array<{ food_id: string | null; kcal: number; protein_g: number | null }> };

export async function runPushes(admin: DB, userId: string, now = new Date()) {
  const tz = process.env.APP_TIMEZONE || "Europe/Lisbon";
  const today = todayInTz(tz, now);
  const hour = hourInTz(now, tz);
  const { count } = await admin.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (!count) return { hour, skipped: "sem subscrições" };

  const settings = await loadSettings(admin, userId);
  const [days, mealsQ, logQ, tomorrowQ, favQ, usageQ, foodsQ] = await Promise.all([
    loadDays(admin, today, today, settings, false, userId),
    admin.from("meals").select("label, meal_items(id)").eq("user_id", userId).eq("date", today),
    admin.from("push_log").select("kind").eq("user_id", userId).eq("date", today),
    admin.from("planned_workouts").select("type, title").eq("user_id", userId).eq("date", addDays(today, 1)).neq("type", "força").order("type").limit(1).maybeSingle(),
    admin.from("recipes").select("id, name, default_label, created_at, recipe_items(food_id, kcal, protein_g)").eq("user_id", userId).eq("kind", "favorite_meal"),
    admin.from("meal_items").select("food_id, description, meals!inner(label, date)").eq("user_id", userId).gte("meals.date", addDays(today, -120)).neq("meals.label", "histórico").limit(3000),
    admin.from("foods").select("id, name, is_favorite").eq("user_id", userId),
  ]);
  const day = days[0];
  const usage = buildUsage(
    ((usageQ.data ?? []) as unknown as Array<{ food_id: string | null; description: string; meals: { label: string } | { label: string }[] }>).map((r) => ({
      food_id: r.food_id,
      description: r.description,
      label: (Array.isArray(r.meals) ? r.meals[0]?.label : r.meals?.label) ?? "",
    })),
    (foodsQ.data ?? []) as Array<{ id: string; name: string; is_favorite: boolean }>,
  );
  const favs = (favQ.data ?? []) as Fav[];
  /** refeição favorita mais provável para esta refeição (pelos alimentos que mais comes nela) */
  const pickFav = (label: string): Fav | null => {
    const pool = favs.filter((f) => f.default_label === label);
    const cands = pool.length ? pool : label === "jantar" ? favs.filter((f) => f.default_label === "almoço") : [];
    const u = usage[label] ?? {};
    const score = (f: Fav) => f.recipe_items.reduce((s, i) => s + (i.food_id ? (u[i.food_id] ?? 0) : 0), 0);
    return [...cands].sort((a, b) => score(b) - score(a) || b.created_at.localeCompare(a.created_at))[0] ?? null;
  };
  const tomorrow = (tomorrowQ.data as { type: string; title: string } | null) ?? null;
  const pushes = decidePushes({
    hour,
    hasWeight: day?.weight_kg !== null && day?.weight_kg !== undefined,
    labelsLogged: ((mealsQ.data ?? []) as Array<{ label: string; meal_items: unknown[] }>).filter((m) => m.meal_items?.length).map((m) => m.label),
    proteinLeft: day?.summary.remaining.protein_g ?? 0,
    tomorrow,
    tomorrowHard: !!tomorrow && ["qualidade", "longo", "prova"].includes(tomorrow.type),
    preHardCarbsG: settings.energy.preHardCarbsG,
    suggestion: (label) => {
      const f = pickFav(label);
      return f ? { name: f.name, kcal: f.recipe_items.reduce((s, i) => s + Number(i.kcal), 0), protein: f.recipe_items.reduce((s, i) => s + Number(i.protein_g ?? 0), 0) } : null;
    },
    alreadySent: ((logQ.data ?? []) as Array<{ kind: PushKind }>).map((r) => r.kind),
  });

  const results: Array<{ kind: string; sent: number; errors: string[] }> = [];
  for (const p of pushes) {
    // reserva primeiro (evita duplicados se dois crons correrem ao mesmo tempo)
    const { error: dup } = await admin.from("push_log").insert({ user_id: userId, kind: p.kind, date: today });
    if (dup) continue;
    let url = p.url;
    if (p.mealLabel) {
      const fav = pickFav(p.mealLabel);
      if (fav) {
        const token = randomBytes(12).toString("base64url");
        await admin.from("push_suggestions").insert({ token, user_id: userId, date: today, label: p.mealLabel, recipe_id: fav.id });
        url = `/registar/${token}`;
      }
    }
    const r = await sendToUser(admin, userId, { title: p.title, body: p.body, url, tag: p.kind });
    results.push({ kind: p.kind, sent: r.sent, errors: r.errors });
  }
  return { hour, results };
}
