import { describe, expect, it } from "vitest";
import { buildAthletePlan } from "../plan/athlete-plan";
import { bodyLines, paceFromText, raceBlockLines, toIntervalsWorkout } from "./intervals-workout";

const plan = buildAthletePlan();
const w = (d: string) => {
  const x = plan.find((p) => p.date === d)!;
  return toIntervalsWorkout(x.title, x.structure).description;
};

describe("treino → formato Intervals.icu", () => {
  it("ritmos", () => {
    expect(paceFromText("8km a fácil (5:30-5:55/km)")).toBe("5:55-5:30/km Pace");
    expect(paceFromText("RHM 4:20/km")).toBe("4:20/km Pace");
    expect(paceFromText("a RHM ajustado")).toBe("4:25-4:10/km Pace");
  });
  it("sábado 14/11: 9km fácil", () => {
    expect(w("2026-11-14")).toBe(
      ["Aquecimento", "- 10m 6:15-5:55/km Pace", "", "Corpo", "- 9km 5:55-5:30/km Pace", "", "Desaquecimento", "- 5m 6:15-5:55/km Pace", "", "Distância total estimada ≈ 11,5 km (com aquecimento e desaquecimento)."].join("\n"),
    );
  });
  it("séries com recuperação", () => {
    expect(bodyLines("4×2000m a RHM ajustado −5s/km c/2min trote.")).toEqual(["4x", "- 2km 4:20-4:05/km Pace", "- 2m 6:15-5:55/km Pace"]);
    expect(bodyLines("6×400m (I: 3:40-3:55/km) c/200m trote + 4×1000m (R10: 3:55-4:10/km) c/90s trote.")).toEqual([
      "6x", "- 0.4km 3:55-3:40/km Pace", "- 0.2km 6:15-5:55/km Pace", "", "4x", "- 1km 4:10-3:55/km Pace", "- 90s 6:15-5:55/km Pace",
    ]);
  });
  it("longo composto 22 km", () => {
    expect(bodyLines("22km: 12km a fácil + 10km a RHM ajustado — LONGO MÁXIMO do ciclo")).toEqual(["- 12km 5:55-5:30/km Pace", "- 10km 4:25-4:10/km Pace"]);
  });
  it("últimos 3 km a ritmo de 10 km", () => {
    expect(bodyLines("10km: últimos 3km a Ritmo 10km (4:00-4:15/km)")).toEqual(["- 7km 5:55-5:30/km Pace", "- 3km 4:15-4:00/km Pace"]);
  });
  it("strides", () => {
    expect(bodyLines("4-6 strides ~20s progressivos (controlado)")).toEqual(["6x", "- 20s 4:10-3:55/km Pace", "- 60s 6:15-5:55/km Pace"]);
  });
  it("todos os treinos de corrida do plano geram texto", () => {
    for (const p of plan.filter((x) => ["fácil", "qualidade", "longo"].includes(x.type))) {
      const d = toIntervalsWorkout(p.title, p.structure).description;
      expect(d, p.date).toMatch(/Corpo\n(\d+x\n)?- /);
      expect(d, p.date).not.toMatch(/NaN|undefined/);
    }
  });
  it("longo só com notas: 10 fácil + 8 a ritmo de meia (15/11)", () => {
    const w = toIntervalsWorkout("Longo 18 km", [
      { kind: "nota", description: "10km a fácil (5:30-5:55/km), FC abaixo de 150" },
      { kind: "nota", description: "8km a ritmo de meia (4:28-4:32/km), FC 165-172" },
      { kind: "nota", description: "5min a caminhar ou trote muito leve" },
      { kind: "nota", description: "Nota: gel ao km 8." },
    ]);
    expect(w.description).toContain("- 10km 5:55-5:30/km Pace\n- 8km 4:32-4:28/km Pace\n- 5m 8:00-6:30/km Pace");
    expect(w.description).toContain("Nota: gel ao km 8.");
  });
  it("RHM ajustado −5s/km e strides depois das séries", () => {
    expect(bodyLines("4×2000m a RHM ajustado −5s/km c/2min trote.")).toEqual(["4x", "- 2km 4:20-4:05/km Pace", "- 2m 6:15-5:55/km Pace"]);
    expect(bodyLines("4×1000m a RHM ajustado, ritmo controlado (não máximo) + 4 strides.")).toEqual(["4x", "- 1km 4:25-4:10/km Pace", "", "4x", "- 20s 4:10-3:55/km Pace", "- 60s 6:15-5:55/km Pace"]);
  });
  it("prova por blocos de km (GP de Natal)", () => {
    const st = [
      "Aquecimento 09:15–09:35: 10–12 min trote",
      "Km 1 (descida): 3:58–4:02, NUNCA abaixo de 3:55 · acumulado 4:00",
      "Km 2 (ligeira subida): 4:10 · acumulado 8:10",
      "Km 3 (subida ~2%): 4:15–4:20 por esforço",
      "Km 4 (plano): 4:08",
      "Km 5 (descida): 4:02–4:05",
      "DECISÃO aos 5 km: ≤20:35 → km 6–8 a 3:58–4:00",
      "Km 6–8 (descida longa): 4:02–4:05 · acumulados 24:41",
      "Km 9 (subida curta): 4:08",
      "Km 10 (descida): tudo o que tiveres · final ~40:50",
    ].map((description) => ({ description }));
    expect(raceBlockLines(st, 10)).toEqual([
      "- 1km 4:02-3:58/km Pace",
      "- 1km 4:13-4:07/km Pace",
      "- 1km 4:20-4:15/km Pace",
      "- 1km 4:11-4:05/km Pace",
      "- 1km 4:05-4:02/km Pace",
      "- 3km 4:05-4:02/km Pace",
      "- 1km 4:11-4:05/km Pace",
      "- 1km 4:02-3:50/km Pace",
    ]);
  });
});
