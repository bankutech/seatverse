import { Suspense, lazy, useEffect, useRef } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { EmptyState } from "./components/StateViews";
import { RouteLoader } from "./components/VenueLoader";
import { useScrollProgress } from "./lib/useScrollEffects";

// Every route is its own chunk. The shell (header + loader) paints first, then the page streams in.
const Films = lazy(() => import("./pages/Films"));
const ScreeningRoom = lazy(() => import("./pages/ScreeningRoom"));
const LandingPage = lazy(() => import("./pages/LandingPage").then((m) => ({ default: m.LandingPage })));
const EventsPage = lazy(() => import("./pages/EventsPage").then((m) => ({ default: m.EventsPage })));
const EventDetailPage = lazy(() => import("./pages/EventDetailPage").then((m) => ({ default: m.EventDetailPage })));
const ExplorePage = lazy(() => import("./pages/ExplorePage").then((m) => ({ default: m.ExplorePage })));
const ComparePage = lazy(() => import("./pages/ComparePage").then((m) => ({ default: m.ComparePage })));
const CheckoutPage = lazy(() => import("./pages/CheckoutPage").then((m) => ({ default: m.CheckoutPage })));
const BookingsPage = lazy(() => import("./pages/BookingsPage").then((m) => ({ default: m.BookingsPage })));
const BookingDetailPage = lazy(() => import("./pages/BookingDetailPage").then((m) => ({ default: m.BookingDetailPage })));
const VenuesPage = lazy(() => import("./pages/VenuesPage").then((m) => ({ default: m.VenuesPage })));
const LoginPage = lazy(() => import("./pages/LoginPage").then((m) => ({ default: m.LoginPage })));
const ManagePage = lazy(() => import("./pages/ManagePage").then((m) => ({ default: m.ManagePage })));
const VenueBuilderPage = lazy(() => import("./pages/VenueBuilderPage").then((m) => ({ default: m.VenueBuilderPage })));
const EventComposerPage = lazy(() => import("./pages/EventComposerPage").then((m) => ({ default: m.EventComposerPage })));

const DeskPage = lazy(() => import("./pages/DeskPage").then((m) => ({ default: m.DeskPage })));
const SeatModelInspectionPage = lazy(() => import("./pages/SeatModelInspectionPage").then((m) => ({ default: m.SeatModelInspectionPage })));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function NotFoundPage() {
  return (
    <main className="sv-page sv-util-page">
      <EmptyState
        title="This page does not exist"
        text="The link may be old, or the event may have been removed."
        action={
          <Link to="/events" className="sv-btn sv-btn--primary">
            Browse events
          </Link>
        }
      />
    </main>
  );
}

export default function App() {
  const location = useLocation();
  const isExplore = location.pathname.endsWith("/explore");
  const progressRef = useRef<HTMLDivElement>(null);
  useScrollProgress(progressRef, !isExplore);

  return (
    <div className="sv-app">
      <a className="sv-skip" href="#sv-main">
        Skip to content
      </a>
      <ScrollToTop />
      <SiteHeader />
      {!isExplore && <div ref={progressRef} className="sv-scroll-progress" aria-hidden="true" />}
      <div id="sv-main" className={`sv-main${!isExplore ? " sv-route-stage" : ""}`} tabIndex={-1}>
        {/* Keyed by path so a failed page resets when the user navigates away. */}
        <ErrorBoundary key={location.pathname}>
          <Suspense fallback={<RouteLoader />}>
            <div key={isExplore ? "explore" : location.pathname} className={isExplore ? "sv-route-explore" : "sv-route-enter"}>
              <Routes location={location}>
              <Route path="/movies/:slug?" element={<Films />} />
              <Route path="/practice" element={<ScreeningRoom />} />
              <Route path="/" element={<LandingPage />} />
              <Route path="/events" element={<EventsPage />} />
              <Route path="/events/:slug" element={<EventDetailPage />} />
              <Route path="/events/:slug/explore" element={<ExplorePage />} />
              <Route path="/venues" element={<VenuesPage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/bookings" element={<BookingsPage />} />
              <Route path="/bookings/:reference" element={<BookingDetailPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/manage" element={<ManagePage />} />
              <Route path="/manage/desk" element={<DeskPage />} />
              <Route path="/manage/venues/new" element={<VenueBuilderPage />} />
              <Route path="/manage/events/new" element={<EventComposerPage />} />
              {import.meta.env.DEV && <Route path="/__internal/seat-model-inspection" element={<SeatModelInspectionPage />} />}
              <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </div>
          </Suspense>
        </ErrorBoundary>
      </div>
      {!isExplore && <SiteFooter />}
    </div>
  );
}
