import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Catches render errors in a page so a single broken view cannot blank the app.
 * The header stays usable and the user can reload or go back to the programme.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("SeatVerse view error", error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="sv-page sv-util-page">
          <div className="sv-state" role="alert">
            <p className="sv-state-mark" aria-hidden="true">
              !
            </p>
            <p className="sv-state-title">This view could not be rendered</p>
            <p className="sv-state-text">
              Something in this page failed while drawing. Your bookings and holds are not affected. Reload the page,
              or go back to the programme.
            </p>
            <div className="sv-state-action sv-error-actions">
              <button type="button" className="sv-btn sv-btn--primary" onClick={() => window.location.reload()}>
                Reload the page
              </button>
              <a href="/" className="sv-btn sv-btn--ghost">
                Go to the home page
              </a>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
