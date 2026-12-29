# Product and visual design

SeatVerse uses a dark auditorium palette with warm amber controls. The live venue remains the focal point on the homepage and in the explorer.

- Instrument Serif sets the headlines. Instrument Sans carries body text and controls. Small category and model labels use monospace.
- The desktop header places navigation above the venue. Below 1024 px the Menu button opens the navigation panel. The menu closes on route changes or Escape.
- The homepage layers a heading and two actions over the shaded lower part of a live 3D arena. On narrow screens the camera occupies the upper part of the layout.
- Event listings and details use category illustrations from `frontend/public/programme.png` and `frontend/public/night-train.png`. These are original AI-generated promotional images. They do not document the venues.
- The explorer uses dark translucent controls with an opaque background behind light text. The footer stays hidden in the explorer.
- The keyboard skip link, brass focus rings and reduced-motion preferences remain available.

Styles load in the order `tokens.css`, `base.css`, `app.css`, then `redesign.css`.

## Loading screens

There are three layers, each with a real job:

1. **First paint (`frontend/index.html`)**: inline CSS and SVG in the HTML, so it shows before any JavaScript or font arrives. The brand mark draws arc by arc over a brass rail sweep; the wordmark is serif with a bordered mono "3D" tag; the note reads "Setting the stage". `main.tsx` fades it out (`is-done`, 450 ms) after React commits the first frame and then removes it from the DOM.
2. **Route chunk (`RouteLoader`)**: `App.tsx` lazy-loads every page. While a chunk downloads, the Suspense fallback shows a small seating-bowl diagram and "Setting the stage".
3. **Venue load (`VenueLoader`)**: the explore page shows an SVG seating bowl (stage bar, four dotted row arcs) whose seats light up in a wave from the centre outward. The steps come from real request state, not timers: "Reading the event" (first request) and "Placing N seats on the plan" (inventory decode). If the inventory request fails, the error state replaces the loader at once.

## Errors and resilience

- `ErrorBoundary` wraps the route area and is keyed by `location.pathname`, so a render error shows a branded panel ("This page hit a snag") with Reload and Home actions, and resets when the user navigates away.
- API failures keep the existing per-page error states (message from the API envelope, "Try again" buttons).
- Unknown paths show a not-found panel with a link to `/events`.

## Honest labels

The product flow moves from event discovery to seat exploration, comparison, a temporary hold, and booking confirmation. The UI labels sightlines as estimates from the venue model, marks demo payments, and notes that views are geometry simulations, not venue photography.

The 3D seat and cinema environment construction is documented in [3D engine](3D_ENGINE.md). Product and visual limitations are listed in [Limitations](LIMITATIONS.md).
