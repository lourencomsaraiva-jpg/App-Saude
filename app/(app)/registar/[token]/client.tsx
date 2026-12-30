"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { registerSuggestion, undoSuggestion } from "./actions";

export function RegisterNow({ token, name }: { token: string; name: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    start(async () => {
      const r = await registerSuggestion(token);
      setMsg({ ok: r.ok, text: r.message });
      setDone(r.ok && !r.already);
    });
  }, [token]);
  return (
    <section className="card space-y-3">
      <h1 className="text-lg font-bold">{name}</h1>
      <p className={`text-sm ${msg && !msg.ok ? "text-bad" : ""}`}>{pending && !msg ? "A registar…" : msg?.text}</p>
      <div className="flex gap-2">
        <Link href="/" className="btn">Ver o dia</Link>
        {done && (
          <button
            className="btn btn-ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await undoSuggestion(token);
                setMsg({ ok: r.ok, text: r.message });
                setDone(false);
              })
            }
          >
            Desfazer
          </button>
        )}
      </div>
    </section>
  );
}
