import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

import { useAuthStore } from "../store/auth";
import { Logo } from "./Logo";

const linkClass = ({ isActive }: { isActive: boolean }) => `sv-nav-link${isActive ? " is-active" : ""}`;

const prefetch = {
  events: () => void import("../pages/EventsPage"),
  venues: () => void import("../pages/VenuesPage"),
  manage: () => void import("../pages/ManagePage"),
  desk: () => void import("../pages/DeskPage"),
};

export function SiteHeader() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const hydrate = useAuthStore((state) => state.hydrate);
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const signOut = async () => {
    await logout();
    navigate("/");
  };

  const next = encodeURIComponent(location.pathname + location.search);
  const canManage = user?.role === "organizer" || user?.role === "admin";

  const links: { to: string; label: string; pre: () => void; end?: boolean }[] = [
    { to: "/movies", label: "Movies", pre: () => void import("../pages/Films") },
    { to: "/practice", label: "Cinema 3D", pre: () => void import("../pages/ScreeningRoom") },
    { to: "/events", label: "Events", pre: prefetch.events },
    { to: "/venues", label: "Venues", pre: prefetch.venues },
  ];
  if (canManage || !user) {
    links.push({ to: "/manage", label: "Manage", pre: prefetch.manage, end: true });
  }
  if (canManage) {
    links.push({ to: "/manage/desk", label: "Box office", pre: prefetch.desk });
  }

  return (
    <header className={`sv-header${menuOpen ? " is-open" : ""}`}>
      <div className="sv-rail-brand">
        <Logo />
      </div>

      <button
        type="button"
        className="sv-menu-btn"
        aria-expanded={menuOpen}
        aria-controls="sv-rail-body"
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span>{menuOpen ? "Close" : "Menu"}</span>
        <span className="sv-menu-icon" aria-hidden="true">
          {menuOpen ? "×" : "≡"}
        </span>
      </button>

      <div className="sv-rail-body" id="sv-rail-body">
        <nav className="sv-nav" aria-label="Primary">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={linkClass}
              onMouseEnter={link.pre}
              onFocus={link.pre}
            >
              <span className="sv-nav-label">{link.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sv-header-auth">
          {user ? (
            <>
              <NavLink to="/bookings" className="sv-header-user" title="Your bookings">
                <span className="sv-avatar" aria-hidden="true">
                  {user.display_name.slice(0, 1).toUpperCase()}
                </span>
                <span className="sv-header-id">
                  <span className="sv-header-name">{user.display_name}</span>
                  <span className="sv-header-role">{user.role} · my bookings</span>
                </span>
              </NavLink>
              <button type="button" className="sv-btn sv-btn--quiet sv-btn--small" onClick={() => void signOut()}>
                Sign out
              </button>
            </>
          ) : (
            <NavLink to={`/login?next=${next}`} className="sv-btn sv-btn--primary sv-btn--small">
              Sign in
            </NavLink>
          )}
        </div>
      </div>
    </header>
  );
}
