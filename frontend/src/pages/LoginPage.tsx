import { type FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { ApiError, api } from "../lib/api";
import { loadHold } from "../lib/hold";
import { useAuthStore } from "../store/auth";

function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/events";
  return value;
}

const DEMO_ACCOUNTS = [
  { label: "Attendee", email: "demo@seatverse.dev", password: "demo1234", note: "Hold seats and book" },
  { label: "Organizer", email: "organizer@seatverse.dev", password: "organizer1234", note: "Create venues and events" },
];

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const user = useAuthStore((state) => state.user);
  const setAuth = useAuthStore((state) => state.setAuth);

  const [mode, setMode] = useState<"login" | "register">(params.get("mode") === "register" ? "register" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Sign in · SeatVerse 3D";
  }, []);

  if (user) return <Navigate to={next} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const auth = mode === "register" ? await api.register(email.trim(), password, displayName.trim()) : await api.login(email.trim(), password);
      setAuth(auth);
      setPassword("");
      navigate(next, { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not sign you in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const signInAsDemo = async (demoEmail: string, demoPassword: string) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError(null);
    setBusy(true);
    try {
      const auth = await api.login(demoEmail, demoPassword);
      setAuth(auth);
      setPassword("");
      navigate(next, { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not sign you in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="sv-page sv-login">
      <div className="sv-login-grid">
        <section className="sv-login-card sv-panel" aria-labelledby="login-title">
          <h1 id="login-title">{mode === "login" ? "Sign in" : "Create your account"}</h1>
          <p className="sv-lede">
            {params.get("next") === "/checkout" && Boolean(loadHold())
              ? "Sign in again to finish your booking. Your seats stay on hold for a few minutes."
              : "An account lets you hold seats, book them and keep your booking history."}
          </p>
          <div className="sv-tabs" role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`sv-tab${mode === "login" ? " is-active" : ""}`}
              onClick={() => {
                setMode("login");
                setError(null);
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={`sv-tab${mode === "register" ? " is-active" : ""}`}
              onClick={() => {
                setMode("register");
                setError(null);
              }}
            >
              New account
            </button>
          </div>
          <form className="sv-form" onSubmit={submit}>
            {mode === "register" && (
              <label className="sv-field">
                <span>Name</span>
                <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" required maxLength={60} placeholder="Your name" />
              </label>
            )}
            <label className="sv-field">
              <span>Email</span>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="you@example.com" />
            </label>
            <label className="sv-field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "register" ? 8 : 1}
                maxLength={128}
                placeholder={mode === "register" ? "At least 8 characters" : "Your password"}
              />
            </label>
            {error && (
              <p className="sv-form-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="sv-btn sv-btn--primary sv-btn--block" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
          <p className="sv-muted sv-login-foot">
            New here? <Link to="/events" className="sv-textlink">Browse events without an account</Link>.
          </p>
        </section>

        {import.meta.env.DEV && <section className="sv-login-demo" aria-labelledby="demo-title">
          <h2 id="demo-title">Demonstration accounts</h2>
          <p>
            These accounts are seeded with the demonstration data. They exist so you can try the full booking and
            organizer flows locally.
          </p>
          <ul className="sv-demo-list">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.email}>
                <div>
                  <strong>{account.label}</strong>
                  <span className="sv-demo-cred">{account.email}</span>
                  <span className="sv-demo-cred">{account.password}</span>
                  <span className="sv-muted">{account.note}</span>
                </div>
                <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={() => void signInAsDemo(account.email, account.password)} disabled={busy}>
                  Sign in as {account.label.toLowerCase()}
                </button>
              </li>
            ))}
          </ul>
          <p className="sv-provenance">Do not reuse a real password here. This is a local demonstration deployment.</p>
        </section>}
      </div>
    </main>
  );
}
