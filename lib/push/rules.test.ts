import { describe, expect, it } from "vitest";
import { decidePushes, type PushState } from "./rules";

const base: PushState = {
  hour: 10, hasWeight: true, labelsLogged: [], proteinLeft: 0, tomorrow: null, tomorrowHard: false, preHardCarbsG: 60,
  suggestion: (l) => (l === "pequeno-almoço" ? { name: "Cacetinho integral com fiambre + iogurte Auchan", kcal: 550, protein: 55.2 } : null),
  alreadySent: [],
};

describe("notificações", () => {
  it("pequeno-almoço com sugestão de um toque", () => {
    expect(decidePushes(base)).toEqual([{ kind: "pequeno-almoço", title: "🍳 Pequeno-almoço", body: "Toca para registar: Cacetinho integral com fiambre + iogurte Auchan (550 kcal, 55 g P).", mealLabel: "pequeno-almoço", url: "/" }]);
  });
  it("não repete nem avisa refeição já registada", () => {
    expect(decidePushes({ ...base, labelsLogged: ["pequeno-almoço"] })).toEqual([]);
    expect(decidePushes({ ...base, alreadySent: ["pequeno-almoço"] })).toEqual([]);
  });
  it("peso só se faltar", () => {
    expect(decidePushes({ ...base, hour: 8, hasWeight: false })[0].kind).toBe("peso");
    expect(decidePushes({ ...base, hour: 8, hasWeight: true })).toEqual([]);
  });
  it("21h: jantar e treino de amanhã com hidratos na véspera de treino forte", () => {
    const r = decidePushes({ ...base, hour: 21, labelsLogged: ["jantar"], tomorrow: { type: "qualidade", title: "3×3km a RHM 4:15" }, tomorrowHard: true });
    expect(r).toHaveLength(1);
    expect(r[0].body).toBe("3×3km a RHM 4:15. Hoje: +60 g de hidratos ao jantar. Prepara a roupa e o pequeno-almoço.");
  });
  it("proteína às 20h só se faltar mais de 30 g", () => {
    expect(decidePushes({ ...base, hour: 20, proteinLeft: 45 })[0].body).toBe("Faltam 45 g de proteína para hoje.");
    expect(decidePushes({ ...base, hour: 20, proteinLeft: 20 })).toEqual([]);
  });
});
