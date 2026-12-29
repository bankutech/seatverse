import { Link } from "react-router-dom";

export function SiteFooter() {
  return (
    <footer className="sv-footer">
      <div className="sv-footer-inner">
        <div className="sv-footer-brand">
          <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
            <circle cx="16" cy="8.2" r="2.6" fill="#3B82F6" />
            <path d="M6.6 15.4a10.2 10.2 0 0 0 18.8 0" fill="none" stroke="#FAFAFA" strokeWidth="2" strokeLinecap="round" />
            <path d="M3 18.6a15.4 15.4 0 0 0 26 0" fill="none" stroke="#D4D4D8" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
            <path d="M0.6 23.4a20.6 20.6 0 0 0 30.8 0" fill="none" stroke="#71717A" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <p>
            <strong>SeatVerse 3D</strong> shows geometry-simulated views from demonstration inventory.
            No real tickets are sold and no card details are collected.
          </p>
        </div>
        <nav className="sv-footer-nav" aria-label="Footer">
          <Link to="/events">Events</Link>
          <Link to="/venues">Venues</Link>
          <Link to="/manage">Manage</Link>
          <a href="#sv-main">Back to top</a>
        </nav>
      </div>
    </footer>
  );
}
