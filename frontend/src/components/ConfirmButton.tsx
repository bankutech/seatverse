import { useState } from "react";

interface Props {
  label: string;
  confirm: string;
  small?: boolean;
  onConfirm: () => Promise<unknown>;
}

export function ConfirmButton({ label, confirm, small, onConfirm }: Props) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const click = async () => {
    if (!armed) return setArmed(true);
    setBusy(true);
    await onConfirm();
    setBusy(false);
    setArmed(false);
  };
  return (
    <button
      type="button"
      className={`sv-btn sv-btn--ghost${small ? " sv-btn--small" : ""}${armed ? " sv-danger" : ""}`}
      disabled={busy}
      onClick={() => void click()}
      onBlur={() => setArmed(false)}
    >
      {busy ? "Working…" : armed ? confirm : label}
    </button>
  );
}
