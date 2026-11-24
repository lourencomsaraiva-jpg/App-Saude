/**
 * Estimativa nutricional de refeições a partir de foto ou texto livre.
 * Por omissão usa o Gemini (FOOD_AI_PROVIDER=gemini); alternativa: Anthropic.
 * A IA só estima quantidades e valores por alimento; as somas e validações são feitas por lib/calc.
 */
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { z } from "zod";
import { round1 } from "../calc/numbers";
import { checkKcalConsistency } from "../calc/nutrition";
import type { FoodRow } from "../types";

export const FoodEstimateSchema = z.object({
  items: z.array(
    z.object({
      description: z.string().describe("Nome do alimento em português europeu, com a preparação (ex.: 'arroz branco cozido')."),
      quantity: z.number().nullable().describe("Quantidade estimada (gramas ou ml; ou unidades se unit = 'un.')."),
      unit: z.string().describe("'g', 'ml' ou 'un.'"),
      kcal: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
      fiber_g: z.number(),
      weight_assumed: z.boolean().describe("true se a quantidade foi estimada/assumida; false se o utilizador a indicou."),
    }),
  ),
  comment: z.string().describe("Uma frase curta com pressupostos relevantes (ex.: azeite assumido)."),
});
export type FoodEstimate = z.infer<typeof FoodEstimateSchema>;

export interface EstimatedItem {
  description: string;
  quantity: number | null;
  unit: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  weight_confirmed: boolean;
  needs_review: boolean;
  check_expected_kcal: number;
}

function systemPrompt(foods: Pick<FoodRow, "name" | "serving" | "kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g">[]) {
  const table = foods.map((f) => `- ${f.name} (${f.serving}): ${f.kcal} kcal, P ${f.protein_g}, H ${f.carbs_g}, G ${f.fat_g}, F ${f.fiber_g}`).join("\n");
  return `És um nutricionista. Estimas a composição nutricional de refeições em Portugal.
Responde só com o JSON pedido, em português europeu.
Regras:
- Um item por alimento visível ou mencionado (inclui molhos, azeite de confeção e bebidas calóricas se forem prováveis; indica-o no comentário).
- Quando o utilizador indicar a quantidade, usa-a e marca weight_assumed = false. Caso contrário estima a porção e marca weight_assumed = true.
- Valores para a quantidade indicada (não por 100 g). kcal coerentes com 4×P + 4×H + 9×G.
- Se o alimento existir nesta tabela pessoal, usa estes valores (escalados à quantidade):
${table}`;
}

function postProcess(est: FoodEstimate): EstimatedItem[] {
  return est.items.map((i) => {
    const item = {
      description: i.description.trim(),
      quantity: i.quantity === null ? null : round1(i.quantity),
      unit: i.unit || "g",
      kcal: round1(i.kcal),
      protein_g: round1(i.protein_g),
      carbs_g: round1(i.carbs_g),
      fat_g: round1(i.fat_g),
      fiber_g: round1(i.fiber_g),
    };
    const check = checkKcalConsistency(item);
    return { ...item, weight_confirmed: !i.weight_assumed, needs_review: !check.ok, check_expected_kcal: check.expectedKcal };
  });
}

function provider(): "gemini" | "anthropic" {
  const p = (process.env.FOOD_AI_PROVIDER || "gemini").toLowerCase();
  return p === "anthropic" ? "anthropic" : "gemini";
}

/** Modelos a tentar, por ordem: GEMINI_MODEL, depois GEMINI_FALLBACK_MODELS (separados por vírgulas). */
function geminiModels(): string[] {
  const main = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.6-flash,gemini-3.5-flash,gemini-3.1-flash-lite,gemini-flash-latest")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([main, ...fallbacks])];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Modelos "flash" que a chave consegue usar agora (a lista do Google muda: nomes antigos passam a dar 404).
 * Guardado em memória durante 6 h.
 */
let discovered: { at: number; models: string[] } | null = null;
async function discoverFlashModels(ai: GoogleGenAI): Promise<string[]> {
  if (discovered && Date.now() - discovered.at < 6 * 3600_000) return discovered.models;
  const names: string[] = [];
  try {
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    for await (const m of pager) {
      const name = (m.name ?? "").replace(/^models\//, "");
      const actions = m.supportedActions ?? [];
      if (!/flash/.test(name) || !actions.includes("generateContent")) continue;
      if (/image|tts|audio|live|embed|thinking-exp|exp-|preview-0[0-9]-/.test(name)) continue;
      names.push(name);
    }
  } catch (e) {
    console.error("Gemini list models", (e as Error).message);
  }
  // mais recentes primeiro; estáveis antes de preview; flash antes de flash-lite
  const ver = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const score = (n: string) => ver(n) * 10 - (/preview/.test(n) ? 2 : 0) - (/lite/.test(n) ? 1 : 0);
  const models = [...new Set(names)].sort((a, b) => score(b) - score(a)).slice(0, 4);
  discovered = { at: Date.now(), models };
  return models;
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

/** Diagnóstico: o pedido exato da estimativa (JSON + raciocínio mínimo) a um modelo concreto. */
export async function probeGeminiModel(model: string, parts: GeminiPart[]): Promise<string> {
  const t0 = Date.now();
  try {
    const est = await viaGemini(parts, "És um nutricionista. Estima a refeição.", [model]);
    return `✅ ${model} — ${est.items.length} itens (${((Date.now() - t0) / 1000).toFixed(1)} s)`;
  } catch (e) {
    return `❌ ${model} — ${(e as Error).message.slice(0, 160)} (${((Date.now() - t0) / 1000).toFixed(1)} s)`;
  }
}

/** Último modelo que respondeu (fica em memória enquanto a função está quente): é tentado primeiro. */
let lastGood: string | null = null;

class GeminiFail extends Error {
  constructor(public model: string, public status: number, msg: string) {
    super(msg);
  }
}

async function viaGemini(parts: GeminiPart[], system: string, only?: string[]): Promise<FoodEstimate> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Falta GEMINI_API_KEY (Vercel → Settings → Environment Variables).");
  const ai = new GoogleGenAI({ apiKey });
  const schema = z.toJSONSchema(FoodEstimateSchema);
  const tried: GeminiFail[] = [];

  /** Um modelo: raciocínio mínimo; se o modelo não aceitar essa opção (400), repete sem ela. */
  const tryModel = async (model: string, cancel: AbortSignal): Promise<FoodEstimate> => {
    for (const fastThinking of [true, false]) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts }],
          config: {
            systemInstruction: system,
            responseMimeType: "application/json",
            responseJsonSchema: schema,
            temperature: 0.2,
            ...(fastThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } } : {}),
            abortSignal: AbortSignal.any([cancel, AbortSignal.timeout(15_000)]),
          },
        });
        if (!res.text) throw new GeminiFail(model, 0, "sem resposta");
        const parsed = FoodEstimateSchema.safeParse(JSON.parse(res.text));
        if (!parsed.success) throw new GeminiFail(model, 0, "formato inválido");
        return parsed.data;
      } catch (e) {
        if (e instanceof GeminiFail) throw e;
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 400 && fastThinking) continue;
        const msg = (e as Error).name === "TimeoutError" || /abort/i.test((e as Error).message) ? "lento" : (e as Error).message.slice(0, 60);
        throw new GeminiFail(model, status, msg);
      }
    }
    throw new GeminiFail(model, 400, "pedido recusado");
  };

  /** Vários modelos ao mesmo tempo: fica a primeira resposta válida e cancela as outras. */
  const race = async (models: string[]): Promise<FoodEstimate | null> => {
    if (!models.length) return null;
    const ctrl = new AbortController();
    try {
      const out = await Promise.any(
        models.map((m) =>
          tryModel(m, ctrl.signal).then((r) => {
            lastGood = m;
            return r;
          }),
        ),
      );
      return out;
    } catch (agg) {
      for (const e of (agg as AggregateError).errors ?? []) {
        if (e instanceof GeminiFail) {
          tried.push(e);
          console.error("Gemini", e.model, e.status, e.message);
          if (e.status === 401 || e.status === 403) throw new Error("A chave do Gemini foi recusada. Verifica GEMINI_API_KEY na Vercel.");
        }
      }
      return null;
    } finally {
      ctrl.abort();
    }
  };

  const configured = only ?? [...new Set([lastGood, ...geminiModels()].filter((m): m is string => !!m))];
  // 1.ª ronda: os 3 primeiros em paralelo
  let result = await race(configured.slice(0, 3));
  // 2.ª ronda: o resto da lista + modelos que a chave tem disponíveis agora
  if (!result && !only) {
    const more = [...configured.slice(3), ...(await discoverFlashModels(ai))].filter((m, i, a) => a.indexOf(m) === i && !tried.some((t) => t.model === m));
    result = await race(more.slice(0, 5));
  }
  // 3.ª ronda: sobrecarga costuma ser passageira — repete os que deram 503/lento uma vez
  if (!result) {
    const busy = [...new Set(tried.filter((t) => t.status >= 500 || t.message === "lento").map((t) => t.model))].slice(0, 3);
    if (busy.length) {
      await sleep(1000);
      result = await race(busy);
    }
  }
  if (result) return result;

  const quota = tried.length > 0 && tried.every((t) => t.status === 429);
  console.error("Gemini falhou:", tried.map((t) => `${t.model}: ${t.status || t.message}`).join("; "));
  throw new Error(
    quota
      ? "Atingiste o limite gratuito do Gemini por agora. Tenta daqui a um minuto ou introduz à mão."
      : "O Gemini gratuito está sobrecarregado neste momento (todos os modelos ocupados). Tenta daqui a 1–2 minutos ou introduz à mão.",
  );
}

async function viaAnthropic(content: Anthropic.ContentBlockParam[], system: string): Promise<FoodEstimate> {
  const client = new Anthropic();
  const res = await client.messages.parse({
    model: process.env.ANTHROPIC_MODEL || "claude-opus-5-5",
    max_tokens: 8000,
    output_config: { effort: "low", format: zodOutputFormat(FoodEstimateSchema) },
    system,
    messages: [{ role: "user", content }],
  });
  if (!res.parsed_output) throw new Error("A IA não devolveu uma estimativa válida.");
  return res.parsed_output;
}

type FoodsForPrompt = Parameters<typeof systemPrompt>[0];

export async function estimateFromText(text: string, foods: FoodsForPrompt): Promise<{ items: EstimatedItem[]; comment: string }> {
  const sys = systemPrompt(foods);
  const prompt = `Refeição: ${text}`;
  const est = provider() === "gemini" ? await viaGemini([{ text: prompt }], sys) : await viaAnthropic([{ type: "text", text: prompt }], sys);
  return { items: postProcess(est), comment: est.comment };
}

export async function estimateFromPhoto(base64: string, mimeType: string, hint: string, foods: FoodsForPrompt): Promise<{ items: EstimatedItem[]; comment: string }> {
  const sys = systemPrompt(foods);
  const prompt = `Estima os alimentos e porções desta fotografia de uma refeição.${hint ? ` Indicação do utilizador: ${hint}` : ""}`;
  // As fotos vão sempre para o Gemini, a não ser que FOOD_AI_PROVIDER=anthropic.
  const est =
    provider() === "gemini"
      ? await viaGemini([{ inlineData: { mimeType, data: base64 } }, { text: prompt }], sys)
      : await viaAnthropic(
          [
            { type: "image", source: { type: "base64", media_type: mimeType as "image/jpeg", data: base64 } },
            { type: "text", text: prompt },
          ],
          sys,
        );
  return { items: postProcess(est), comment: est.comment };
}
