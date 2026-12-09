"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  GraduationCap, User, Lock, Eye, EyeOff, ArrowRight, ShieldCheck,
  AlertCircle, CheckCircle2, CreditCard, CalendarClock, ArrowBigUp,
} from "lucide-react";
import s from "./login.module.css";

function safeNext(n: string | null): string {
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/login") ? n : "/";
}

function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [caps, setCaps] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const userRef = useRef<HTMLInputElement>(null);

  useEffect(() => { userRef.current?.focus(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state !== "idle") return;
    setError(null);
    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      setShake(true);
      return;
    }
    setState("loading");
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password, remember }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setState("idle");
        setError(d?.error || "Sign-in failed. Please try again.");
        setPassword("");
        setShake(true);
        return;
      }
      setState("done");
      setTimeout(() => window.location.assign(next), 450);
    } catch {
      setState("idle");
      setError("Couldn’t reach the server. Check your connection and try again.");
      setShake(true);
    }
  }

  const onKey = (e: React.KeyboardEvent) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  return (
    <div className={s.cardWrap}>
      <div className={`${s.card} ${shake ? s.shake : ""}`} onAnimationEnd={() => setShake(false)}>
        <div className={s.mobileBrand}>
          <div className={s.brand}>
            <div className={s.mark}><GraduationCap size={21} color="#09090B" /></div>
            <div>
              <div className={s.brandName}>ConfiDentist</div>
              <div className={s.brandSub}>Admin Portal</div>
            </div>
          </div>
        </div>

        <h1 className={s.title}>Welcome back</h1>
        <p className={s.subtitle}>Sign in to the ConfiDentist dashboard.</p>

        <form className={s.form} onSubmit={submit} noValidate>
          <div className={s.field}>
            <input
              ref={userRef}
              id="username"
              className={`${s.input} ${error ? s.inputError : ""}`}
              placeholder=" "
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => { setUsername(e.target.value); setError(null); }}
              disabled={state !== "idle"}
            />
            <label htmlFor="username" className={s.label}>Username</label>
            <User size={17} className={s.icon} aria-hidden="true" />
          </div>

          <div className={s.field}>
            <input
              id="password"
              type={show ? "text" : "password"}
              className={`${s.input} ${error ? s.inputError : ""}`}
              placeholder=" "
              autoComplete="current-password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(null); }}
              onKeyDown={onKey}
              onKeyUp={onKey}
              disabled={state !== "idle"}
            />
            <label htmlFor="password" className={s.label}>Password</label>
            <Lock size={17} className={s.icon} aria-hidden="true" />
            <button
              type="button"
              className={s.eye}
              onClick={() => setShow((v) => !v)}
              aria-label={show ? "Hide password" : "Show password"}
              tabIndex={-1}
            >
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>

          <div className={s.row}>
            <label className={s.check}>
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Keep me signed in for 30 days
            </label>
            {caps && <span className={s.caps}><ArrowBigUp size={13} /> Caps Lock is on</span>}
          </div>

          {error && (
            <div className={s.error} role="alert">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className={`${s.button} ${state === "done" ? s.success : ""}`} disabled={state !== "idle"}>
            {state === "loading" ? (
              <><span className={s.spinner} aria-hidden="true" /> Signing in…</>
            ) : state === "done" ? (
              <><CheckCircle2 size={18} /> Welcome</>
            ) : (
              <>Sign in <ArrowRight size={18} className={s.arrow} /></>
            )}
          </button>
        </form>

        <div className={s.secure}>
          <ShieldCheck size={14} /> Private staff area · encrypted connection
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className={s.screen}>
      <div className={s.backdrop} aria-hidden="true">
        <div className={`${s.orb} ${s.orbA}`} />
        <div className={`${s.orb} ${s.orbB}`} />
        <div className={`${s.orb} ${s.orbC}`} />
        <div className={s.grid} />
        <div className={s.grain} />
      </div>

      <section className={s.story}>
        <div className={s.brand}>
          <div className={s.mark}><GraduationCap size={21} color="#09090B" /></div>
          <div>
            <div className={s.brandName}>ConfiDentist</div>
            <div className={s.brandSub}>Admin Portal</div>
          </div>
        </div>

        <div>
          <h2 className={s.headline}>
            Every payment,<br />
            <span className={s.shine}>every student,</span><br />
            one place.
          </h2>
          <p className={s.lede}>
            Orders, installment plans and Stripe payments, reconciled and up to date, for the whole ConfiDentist team.
          </p>
          <div className={s.tiles}>
            <div className={s.tile}>
              <div className={s.tileIcon}><CreditCard size={15} /></div>
              <div className={s.tileTitle}>Stripe-verified</div>
              <div className={s.tileText}>Each payment matched to its charge</div>
            </div>
            <div className={s.tile}>
              <div className={s.tileIcon}><CalendarClock size={15} /></div>
              <div className={s.tileTitle}>Installments</div>
              <div className={s.tileText}>Due dates, early and late at a glance</div>
            </div>
            <div className={s.tile}>
              <div className={s.tileIcon}><ShieldCheck size={15} /></div>
              <div className={s.tileTitle}>Staff only</div>
              <div className={s.tileText}>Private, signed-in access</div>
            </div>
          </div>
        </div>

        <div className={s.foot}>
          <span><span className={s.dot} />All systems running</span>
          <span>© {new Date().getFullYear()} ConfiDentist</span>
        </div>
      </section>

      <section className={s.side}>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </section>
    </div>
  );
}
