/** Diagnóstico (CRON_SECRET): tempo de cada leitura usada pelos ecrãs, no servidor. */
import { NextResponse, type NextRequest } from "next/server";
import { addDays, todayInTz, weekStart } from "@/lib/calc/dates";
import { loadDays } from "@/lib/data/days";
import { loadPlannedExecution } from "@/lib/data/execution";
import { loadSettings } from "@/lib/data/settings";
import { resolveUser } from "@/lib/mcp/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const boot = Date.now();

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const out: Record<string, number | string> = { instancia_ms: Date.now() - boot };
  const t = async <T,>(k: string, f: () => Promise<T>) => {
    const t0 = performance.now();
    const r = await f();
    out[k] = Math.round(performance.now() - t0);
    return r;
  };
  const db = createAdminClient();
  const userId = (await t("utilizador", () => resolveUser(db)))!;
  const today = todayInTz();
  const settings = await t("definicoes", () => loadSettings(db));
  await t("ping_supabase", async () => db.from("profile").select("id").limit(1));
  await t("hoje_dias", () => loadDays(db, today, today, settings, false, userId));
  await t("hoje_uso_favoritos", async () => db.from("meal_items").select("food_id, description, meals!inner(label, date)").gte("meals.date", addDays(today, -120)).neq("meals.label", "histórico").limit(3000));
  await t("hoje_alimentos", async () => db.from("foods").select("*").eq("user_id", userId));
  await t("diario_30dias", () => loadDays(db, addDays(today, -29), today, settings, true, userId));
  await t("diario_execucao", () => loadPlannedExecution(db, addDays(today, -29), today));
  await t("evolucao_12sem", () => loadDays(db, addDays(weekStart(today), -77), today, settings, false, userId));
  await t("evolucao_execucao", () => loadPlannedExecution(db, addDays(weekStart(today), -77), today));
  await t("plano", async () => db.from("planned_workouts").select("*").eq("user_id", userId));
  return NextResponse.json(out);
}
