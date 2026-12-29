# API

The FastAPI app is mounted under `/api`. OpenAPI is available from the running local server at `/docs`. JSON errors use a `detail` object with a stable `code` and user-facing `message`.

## Main routes

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an attendee account. |
| `POST` | `/api/auth/login` | Exchange credentials for a bearer token. |
| `GET` | `/api/auth/me` | Read the current authenticated user. |
| `GET` | `/api/venues` | List public venues. |
| `GET` | `/api/venues/{slug}` | Read a venue and its configuration. |
| `POST` | `/api/venues/preview` | Validate and generate a non-persisted layout preview. |
| `POST` / `PUT` | `/api/venues` and `/api/venues/{id}` | Organizer venue create/update. |
| `GET` | `/api/events` | List published events. |
| `GET` | `/api/events/{slug}` | Read event details. |
| `GET` | `/api/events/{id}/seats` | Read seat inventory with ETag revalidation. |
| `POST` | `/api/events/{id}/reservations` | Hold selected seats. |
| `DELETE` | `/api/reservations/{id}` | Release a reservation. |
| `POST` | `/api/bookings` | Confirm a booking from active reservations. |
| `GET` | `/api/me/reservations` | List the user's active reservations. |
| `GET` | `/api/me/bookings` | List the user's bookings. |
| `GET` | `/api/bookings/{reference}` | Read a booking by reference. |
| `GET` | `/api/ws/events/{id}` | Receive event inventory changes. |

Organizer event management, desk operations, admin tools, and exact request/response fields are defined by route and Pydantic schema code. The live OpenAPI document is the source of truth for those details.

## Inventory and realtime

Seat inventory responds with an ETag based on event ID and inventory version. Clients can send `If-None-Match` and receive `304`. WebSocket event messages include an initial hello, seat updates, and inventory reset events. The current room manager and cache are in-process; multi-worker deployments need a shared broker and cache before scaling.

## Payment behavior

The demo gateway approves without moving money. No card number, CVV, or bank details are accepted or stored. A non-demo payment provider must be configured explicitly; the unconfigured path fails closed.
