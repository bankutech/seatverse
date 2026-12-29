import { type PointerEvent, useMemo, useState } from "react";
import qrcode from "qrcode-generator";

interface Props {
  value: string;
  reference: string;
  seats: string[];
}

function tilt(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = event.currentTarget;
  const box = el.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width - 0.5;
  const y = (event.clientY - box.top) / box.height - 0.5;
  el.style.transform = `perspective(900px) rotateX(${-y * 6}deg) rotateY(${x * 8}deg)`;
}

/**
 * Signature Effect 3: Printed theatre ticket with a perforated tear-off flap
 * that tears cleanly to reveal the door QR code (keyboard accessible & reduced-motion safe).
 */
export function TicketCode({ value, seats, reference }: Props) {
  const [torn, setTorn] = useState(false);

  const qrUrl = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    return qr.createDataURL(5, 8);
  }, [value]);

  return (
    <div
      className={`sv-stub${torn ? " is-torn" : ""}`}
      onPointerMove={tilt}
      onPointerLeave={(e) => {
        e.currentTarget.style.transform = "";
      }}
    >
      <div className="sv-stub-main">
        <span>Admit {seats.length}, row and seat</span>
        <strong>{seats.join("  ")}</strong>
        <span className="sv-num">{reference}</span>
      </div>

      <div className="sv-stub-perf" aria-hidden="true" />

      <div className="sv-stub-qrwrap">
        <img src={qrUrl} alt={`Door code for booking ${reference}`} width={132} height={132} />
        <button
          type="button"
          className="sv-stub-flap"
          onClick={() => setTorn(true)}
          aria-expanded={torn}
          tabIndex={torn ? -1 : 0}
          aria-label={`Tear perforation to reveal door QR code for ${reference}`}
        >
          <span className="sv-stub-flap-tag">Tear stub</span>
          <span className="sv-stub-flap-hint">Reveal QR</span>
        </button>
      </div>
    </div>
  );
}
