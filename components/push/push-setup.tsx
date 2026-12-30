"use client";
import { useEffect, useState } from "react";

/** Ativar/desativar notificações neste telemóvel (Web Push; no iPhone, só com a app no ecrã principal). */
function urlB64ToUint8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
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
      const reg = await navigator.serviceWorker.ready;
      setState((await reg.pushManager.getSubscription()) ? "ligadas" : "desligadas");
    })().catch(() => setState("sem-suporte"));
  }, []);

  const enable = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") {
        setState("bloqueadas");
        return;
      }
      const { publicKey } = await (await fetch("/api/push/key")).json();
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) }));
      const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new Error((await r.json()).error ?? "Erro ao guardar");
      setState("ligadas");
      await fetch("/api/push/test", { method: "POST" });
      setMsg("Ativadas. Deves ter recebido uma notificação de teste.");
    } catch (e) {
      setMsg(`Não foi possível ativar: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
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
    setMsg(r.ok ? "Notificação de teste enviada." : "Falhou o envio do teste.");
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
      {state === "desligadas" && <button className="btn" disabled={busy} onClick={enable}>Ativar notificações</button>}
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
