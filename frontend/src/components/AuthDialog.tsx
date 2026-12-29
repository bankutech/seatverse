import { type FormEvent, useEffect, useRef, useState } from "react";

import { ApiError, api } from "../lib/api";
import type { User } from "../lib/types";
import { useAuthStore } from "../store/auth";

interface AuthDialogProps {
  open: boolean;
  mode?: "login" | "register";
  reason?: string;
  onClose: () => void;
  onSuccess: (user: User) => void;
}

export function AuthDialog({ open, mode: initialMode = "login", reason, onClose, onSuccess }: AuthDialogProps) {
  const setAuth = useAuthStore((state) => state.setAuth);
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setPassword("");
      return;
    }
    setMode(initialMode);
    setError(null);
    const timer = window.setTimeout(() => firstField.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const fillDemo = () => {
    setMode("login");
    setEmail("demo@seatverse.dev");
    setPassword("demo1234");
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const auth = mode === "register" ? await api.register(email.trim(), password, displayName.trim()) : await api.login(email.trim(), password);
      setAuth(auth);
      setPassword("");
      onSuccess(auth.user);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not sign you in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="sv-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sv-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <div className="sv-modal-head">
          <h2 id="auth-title">{mode === "login" ? "Sign in to hold seats" : "Create your SeatVerse account"}</h2>
          <button type="button" className="sv-icon-btn" onClick={onClose} aria-label="Close sign in dialog">
            ×
          </button>
        </div>
        {reason && <p className="sv-modal-reason">{reason}</p>}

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

        <form className="sv-form" onSubmit={submit} noValidate={false}>
          {mode === "register" && (
            <label className="sv-field">
              <span>Name</span>
              <input
                ref={mode === "register" ? firstField : undefined}
                name="name"
                autoComplete="name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
                minLength={1}
                maxLength={60}
                placeholder="Your name"
              />
            </label>
          )}
          <label className="sv-field">
            <span>Email</span>
            <input
              ref={mode === "login" ? firstField : undefined}
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              placeholder="you@example.com"
            />
          </label>
          <label className="sv-field">
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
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
        <div className="sv-modal-foot">
          <p>Demonstration inventory. No payment details are ever requested.</p>
          {import.meta.env.DEV && <button type="button" className="sv-btn sv-btn--quiet sv-btn--small" onClick={fillDemo}>
            Use the demo attendee
          </button>}
        </div>
      </div>
    </div>
  );
}
