/**
 * Que notificações enviar agora (função pura, testada). Corre de hora a hora (cron às :07, hora de Lisboa).
 */
export type PushKind = "peso" | "pequeno-almoço" | "almoço" | "jantar" | "proteina" | "treino-amanha";

export interface PushState {
  hour: number;
  hasWeight: boolean;
  labelsLogged: string[]; // refeições já registadas hoje
  proteinLeft: number;
  tomorrow: { type: string; title: string } | null;
  tomorrowHard: boolean;
  preHardCarbsG: number;
  suggestion: (label: string) => { name: string; kcal: number; protein: number } | null;
  alreadySent: PushKind[];
}

export interface PushOut {
  kind: PushKind;
  title: string;
  body: string;
  /** refeição a registar com um toque */
  mealLabel?: string;
  url: string;
}

const fmt = (n: number) => String(Math.round(n));

export function decidePushes(s: PushState): PushOut[] {
  const out: PushOut[] = [];
  const add = (p: PushOut) => {
    if (!s.alreadySent.includes(p.kind)) out.push(p);
  };
  const meal = (kind: PushKind, label: string, title: string) => {
    if (s.labelsLogged.includes(label)) return;
    const sug = s.suggestion(label);
    add(
      sug
        ? { kind, title, body: `Toca para registar: ${sug.name} (${fmt(sug.kcal)} kcal, ${fmt(sug.protein)} g P).`, mealLabel: label, url: "/" }
        : { kind, title, body: "Ainda não registaste esta refeição.", url: "/" },
    );
  };

  if (s.hour === 8 && !s.hasWeight) add({ kind: "peso", title: "⚖️ Pesa-te", body: "Antes do pequeno-almoço, depois da casa de banho.", url: "/" });
  if (s.hour === 10) meal("pequeno-almoço", "pequeno-almoço", "🍳 Pequeno-almoço");
  if (s.hour === 14) meal("almoço", "almoço", "🍽️ Almoço");
  if (s.hour === 20 && s.proteinLeft > 30) add({ kind: "proteina", title: "🥩 Proteína", body: `Faltam ${fmt(s.proteinLeft)} g de proteína para hoje.`, url: "/" });
  if (s.hour === 21) {
    meal("jantar", "jantar", "🍽️ Jantar");
    if (s.tomorrow && s.tomorrow.type !== "descanso") {
      const t = s.tomorrow.title.replace(/^🏁\s*|^🎯\s*/u, "");
      add({
        kind: "treino-amanha",
        title: s.tomorrow.type === "prova" ? "🏁 Amanhã é dia de prova" : "🏃 Treino de amanhã",
        body: `${t}.${s.tomorrowHard ? ` Hoje: +${s.preHardCarbsG} g de hidratos ao jantar.` : ""} Prepara a roupa e o pequeno-almoço.`,
        url: "/plano",
      });
    }
  }
  return out;
}
