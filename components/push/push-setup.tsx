"use client";
import { useEffect, useState } from "react";

/** Ativar/desativar notificações neste telemóvel (Web Push; no iPhone, só com a app no ecrã principal). */
function urlB64ToUint8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const log = (step: string, message?: string) =>
  fetch("/api/push/debug", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, message }) }).catch(() => {});

/** Promessa com limite de tempo (no iPhone alguns passos podem ficar pendurados sem erro). */
function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${what}: sem resposta ao fim de ${ms / 1000} s`)), ms))]);
}

/** Registo do service worker (regista-o se ainda não estiver). */
async function swRegistration() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  const reg = existing ?? (await navigator.serviceWorker.register("/sw.js"));
  await withTimeout(navigator.serviceWorker.ready, 10_000, "Service worker");
  return reg;
}

type State = "a-verificar" | "sem-suporte" | "instalar" | "bloqueadas" | "desligadas" | "ligadas";

export function PushSetup() {
  const [state, setState] = useState<State>("a-verificar");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState(/iPhone|iPad/.test(navigator.userAgent) && !standalone ? "instalar" : "sem-suporte");
      if (Notification.permission === "denied") return setState("bloqueadas");
      const reg = await swRegistration();
      setState((await reg.pushManager.getSubscription()) ? "ligadas" : "desligadas");
    })().catch((e) => {
      log("verificar", (e as Error).message);
      setState("desligadas");
    });
  }, []);

  const enable = async () => {
    setBusy(true);
    setMsg("A pedir autorização…");
    let step = "autorização";
    try {
      log("inicio", `permission=${Notification.permission}`);
      // tem de ser o primeiro passo depois do toque (o iPhone exige-o)
      const perm = await withTimeout(Notification.requestPermission(), 60_000, "Autorização");
      log("autorizacao", perm);
      if (perm !== "granted") {
        setState("bloqueadas");
        setMsg(perm === "denied" ? "Recusaste as notificações. Ativa-as em Definições do iPhone → Notificações → Treino & Nutrição." : "A autorização não foi dada.");
        return;
      }
      step = "chave";
      setMsg("A ligar ao servidor…");
      const kr = await fetch("/api/push/key");
      if (!kr.ok) throw new Error(`chave ${kr.status}`);
      const { publicKey } = await kr.json();
      step = "service worker";
      const reg = await swRegistration();
      step = "subscrever";
      setMsg("A registar este telemóvel…");
      const sub = (await reg.pushManager.getSubscription()) ?? (await withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) }), 20_000, "Subscrição"));
      step = "guardar";
      const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `guardar ${r.status}`);
      log("ok");
      setState("ligadas");
      const t = await (await fetch("/api/push/test", { method: "POST" })).json().catch(() => ({ ok: false }));
      setMsg(t.ok ? "Ativadas. Deves ter recebido uma notificação de teste." : `Ativadas, mas o envio do teste falhou: ${(t.errors ?? []).join("; ") || "sem detalhe"}.`);
    } catch (e) {
      log(`erro:${step}`, (e as Error).message);
      setMsg(`Não foi possível ativar (${step}): ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const disable = async () => {
    setBusy(true);
    try {
      const reg = await swRegistration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("desligadas");
      setMsg("Notificações desligadas neste telemóvel.");
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setBusy(true);
    const r = await (await fetch("/api/push/test", { method: "POST" })).json().catch(() => ({ ok: false }));
    setMsg(r.ok ? "Notificação de teste enviada." : `Falhou o envio do teste${r.errors?.length ? `: ${r.errors.join("; ")}` : ""}.`);
    setBusy(false);
  };

  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-muted">
        Peso às 8h (se faltar), pequeno-almoço às 10h, almoço às 14h e jantar às 21h (só se não estiverem registados, com sugestão: tocas e fica registado), proteína em falta às 20h e o treino de amanhã às 21h.
      </p>
      {state === "instalar" && <p>No iPhone, as notificações só funcionam com a app instalada: Safari → Partilhar → <b>Adicionar ao ecrã principal</b>, e abre-a a partir daí.</p>}
      {state === "sem-suporte" && <p>Este navegador não suporta notificações.</p>}
      {state === "bloqueadas" && <p>As notificações estão bloqueadas. No iPhone: Definições → Notificações → Treino &amp; Nutrição → Permitir.</p>}
      {(state === "desligadas" || state === "a-verificar") && <button className="btn" disabled={busy} onClick={enable}>{busy ? "A ativar…" : "Ativar notificações"}</button>}
      {state === "ligadas" && (
        <div className="flex flex-wrap gap-2">
          <span className="self-center text-good">✓ Ativas neste telemóvel</span>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={test}>Enviar teste</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={disable}>Desligar</button>
        </div>
      )}
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </div>
  );
}
