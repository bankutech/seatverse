import { type ReactNode } from "react";

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span className="sv-spinner" role="status" aria-label={label}>
      <span className="sv-spinner-ring" aria-hidden="true" />
    </span>
  );
}

export function LoadingState({ title, text }: { title: string; text?: string }) {
  return (
    <div className="sv-state" role="status" aria-live="polite">
      <Spinner label={title} />
      <p className="sv-state-title">{title}</p>
      {text && <p className="sv-state-text">{text}</p>}
    </div>
  );
}

export function ErrorState({ title = "Something went wrong", message, action }: { title?: string; message: string; action?: ReactNode }) {
  return (
    <div className="sv-state" role="alert">
      <p className="sv-state-mark" aria-hidden="true">
        !
      </p>
      <p className="sv-state-title">{title}</p>
      <p className="sv-state-text">{message}</p>
      {action && <div className="sv-state-action">{action}</div>}
    </div>
  );
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="sv-state">
      <p className="sv-state-title">{title}</p>
      {text && <p className="sv-state-text">{text}</p>}
      {action && <div className="sv-state-action">{action}</div>}
    </div>
  );
}

export function EventsListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading events">
      <span className="sv-sr-only">Loading events…</span>
      <ul className="sv-event-list" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <li key={index} className="sv-event-row">
            <div className="sv-event-date">
              <span className="sv-skeleton-line" style={{ width: "44px", height: "34px" }} />
              <span className="sv-skeleton-line" style={{ width: "32px", height: "12px", marginTop: "4px" }} />
            </div>
            <div className="sv-event-main">
              <span className="sv-skeleton-line" style={{ width: "42%", height: "13px" }} />
              <span className="sv-skeleton-line" style={{ width: "74%", height: "24px", margin: "8px 0 6px" }} />
              <span className="sv-skeleton-line" style={{ width: "34%", height: "14px" }} />
            </div>
            <div className="sv-event-meta">
              <span className="sv-skeleton-line" style={{ width: "68%", height: "14px" }} />
              <span className="sv-skeleton-line" style={{ width: "54%", height: "14px" }} />
              <span className="sv-skeleton-line" style={{ width: "170px", height: "3px", marginTop: "4px" }} />
            </div>
            <div className="sv-event-price">
              <span className="sv-skeleton-line" style={{ width: "34px", height: "11px" }} />
              <span className="sv-skeleton-line" style={{ width: "70px", height: "22px", marginTop: "4px" }} />
              <span className="sv-skeleton-line" style={{ width: "86px", height: "13px", marginTop: "6px" }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EventDetailSkeleton() {
  return (
    <main className="sv-page sv-event-detail" role="status" aria-busy="true" aria-label="Loading event">
      <span className="sv-sr-only">Loading event…</span>
      <div className="sv-backlink" aria-hidden="true">
        <span className="sv-skeleton-line" style={{ width: "92px", height: "15px" }} />
      </div>

      <header className="sv-event-hero" aria-hidden="true">
        <span className="sv-skeleton-line" style={{ width: "220px", height: "14px" }} />
        <span
          className="sv-skeleton-line"
          style={{ width: "min(520px, 88%)", height: "clamp(2.2rem, 4.2vw, 3.2rem)", marginTop: "12px" }}
        />
        <span className="sv-skeleton-line" style={{ width: "180px", height: "18px", marginTop: "12px" }} />
        <dl className="sv-event-facts">
          {[148, 120, 176, 168].map((width, index) => (
            <div key={index}>
              <dt>
                <span className="sv-skeleton-line" style={{ width: "54px", height: "11px" }} />
              </dt>
              <dd>
                <span className="sv-skeleton-line" style={{ width: `${width}px`, height: "17px", marginTop: "4px" }} />
              </dd>
            </div>
          ))}
        </dl>
        <div className="sv-event-actions">
          <span className="sv-skeleton-line" style={{ width: "224px", height: "50px" }} />
        </div>
      </header>

      <div className="sv-event-columns" aria-hidden="true">
        <section>
          <span className="sv-skeleton-line" style={{ width: "180px", height: "24px" }} />
          <span className="sv-skeleton-line" style={{ width: "96%", height: "15px", marginTop: "16px" }} />
          <span className="sv-skeleton-line" style={{ width: "84%", height: "15px", marginTop: "8px" }} />
          <span className="sv-skeleton-line" style={{ width: "62%", height: "15px", marginTop: "8px" }} />
          <span className="sv-skeleton-line" style={{ width: "118px", height: "18px", marginTop: "32px" }} />
          <ul className="sv-price-list">
            {[0, 1, 2].map((index) => (
              <li key={index}>
                <span className="sv-skeleton-line" style={{ width: "10px", height: "10px" }} />
                <span className="sv-price-name">
                  <span className="sv-skeleton-line" style={{ width: "44%", height: "15px" }} />
                  <span className="sv-skeleton-line" style={{ width: "30%", height: "12px", marginTop: "5px" }} />
                </span>
                <span className="sv-skeleton-line" style={{ width: "60px", height: "18px" }} />
              </li>
            ))}
          </ul>
        </section>

        <aside className="sv-venue-facts sv-skeleton-card">
          <span className="sv-skeleton-line" style={{ width: "64%", height: "22px" }} />
          <span className="sv-skeleton-line" style={{ width: "48%", height: "14px", marginTop: "4px" }} />
          <span className="sv-skeleton-line" style={{ width: "95%", height: "14px", marginTop: "8px" }} />
          <span className="sv-skeleton-line" style={{ width: "82%", height: "14px" }} />
          <dl className="sv-fact-grid">
            {[0, 1].map((index) => (
              <div key={index}>
                <dt>
                  <span className="sv-skeleton-line" style={{ width: "90px", height: "12px" }} />
                </dt>
                <dd>
                  <span className="sv-skeleton-line" style={{ width: "160px", height: "15px", marginTop: "4px" }} />
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </main>
  );
}
