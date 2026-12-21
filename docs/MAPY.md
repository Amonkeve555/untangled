# Mapy.com route distance — 2026-12-17

First Mapy.com slice (owner-requested 2026-12-17, ahead of the v0.14 roadmap item).

## What it does

`/deliveries` → "Vzdálenost a cena dopravy" has a **Spočítat přes Mapy.com** button. The browser sends the planned stops' delivery addresses (in route order) and a round-trip switch to `POST /api/maps/route`. The server:

1. geocodes the departure point (`origin` in the request; default `Sivice`, see below) and every stop with `GET https://api.mapy.com/v1/geocode` (first hit, `lang=cs`),
2. measures one car route (`routeType=car_fast`) through them with `GET https://api.mapy.com/v1/routing/route`, ending back at the origin when the switch is on,
3. draws the route with `GET https://api.mapy.com/v1/static/map` (route line simplified to at most 120 points, area from the route's bounding box, markers S = departure point and 1…n = stops) and returns it inline as a PNG data URL; if only the picture fails, `mapImage` is null and the kilometers still work,
4. returns kilometers (rounded to 0.1 km), driving minutes, the resolved place labels and a `https://mapy.com/fnc/v1/route` link that opens the same route without an API key.

The person sees which place each address resolved to, clicks **Použít … km** to put the value into the distance field, and still saves it with the existing distance command. Nothing is saved automatically, and the estimate stays independent of approved quote transport lines.

## Shortest order proposal

On a dated route with at least two stops, **Seřadit nejkratší trasu** sends the same addresses and round-trip switch to `POST /api/maps/optimize`. The server geocodes origin + stops, asks `GET https://api.mapy.com/v1/routing/matrix-m` (car_fast) for the travel time and distance between every pair (split into requests of at most 100 cells), and finds the exact fastest visiting order with Held–Karp (fine for ≤ 15 stops). It returns `order` (indices into the sent places), km, minutes and minutes saved against the current order. An unreachable pair answers 422.

The UI only shows the proposal. The person clicks **Použít toto pořadí**, which sends the existing `run-reorder` command (same stop set + expected current list), so a route changed meanwhile is rejected. Sorting is hidden when a stop can't be resolved and blocked while the route is on the road. Kilometers are not saved by sorting; measure and save them again afterwards.

## Address suggestions

Address fields (manual stop, order "Místo dodání", calculation "Místo dodání") use `AddressInput`. After 3+ typed characters and a 350 ms pause the browser posts `{ query }` to `POST /api/maps/suggest` (same checks as the other endpoints). The server calls `GET https://api.mapy.com/v1/suggest` (`lang=cs`, `locality=cz`, `limit=6`, types address/street/municipality/part/poi) and returns `{ name, location, zip, value }`; `value` (e.g. "Masarykova 1, 602 00 Brno") fills the field only when the person picks it with mouse or arrow keys + Enter. Free text always works. Answers are cached per query in the tab; after a 401/503 (no key, local demo) the tab stops asking. Cost: 4 credits per suggest call.

## Transport price in a quote

In a draft quote's calculation, **Spočítat dopravu přes Mapy.com** measures the car route from the company departure point to the quote's delivery place (switch "Tam i zpět", on by default) with the same `/api/maps/route` endpoint and shows km, minutes and the transport price (km × price of the per-km item). **Přidat / Změnit dopravu na … km** sends the case command `transport` (`{ quoteId, km }`): it sets the quantity of the quote's per-km transport line (the demo item "Doprava", otherwise a catalog item with unit km) or adds that line, and logs "Doprava … km podle Mapy.com". Locked (approved) quotes refuse it; a catalog without a per-km item gets a Czech error. Price and cost per km stay as in the catalog/line and can still be edited by hand.

## Configuration and limits

- `MAPY_API_KEY` is a server-only environment variable (Vercel, Production). Without it the endpoint answers 503 with a Czech hint; the rest of the planner works unchanged.
- Hosted (Supabase) mode requires a signed-in user; local demo mode has no accounts. Same-origin and JSON content type are checked; the key never reaches the browser or the response.
- At most 15 stops per request (Mapy.com waypoint limit). Calls time out after 10 s; 401/403/429 map to safe messages.
- Cost: geocode and route are 4 credits each, so one route is 4 × (stops + 2) credits plus the static map (cost not listed on the pricing page; verify in the Mapy.com account). The Basic tariff includes 250,000 free credits per month; paid consumption must be turned on separately.
- Addresses are sent to Seznam's Mapy.com API. Treat this as an external processor once real customer addresses are used.
- The map is a static picture (no pan/zoom) so the key never reaches the browser; Mapy.com terms forbid storing or long-term caching it, so it is never saved.
- Matrix cost: 40 credits per 10 × 10 cells, so sorting 15 stops (16 × 16 points) costs about 4 × 17 geocode credits + ~110 matrix credits.
- Not implemented: capacity in sorting, caching geocodes.

Tests: `tests/unit/mapy.test.ts` and `tests/unit/mapy-optimize.test.ts` use a fake provider; no real Mapy.com call is made in tests.

## Departure point

Routes start (and, with the round-trip switch, end) at a departure point. The company default is `deliveryDepot` in the workspace state (residual JSON, no migration), set in Rozvozy → "Výchozí místo výjezdu firmy" through the delivery command `run-depot` (`{ value }`; empty or `Sivice` clears it). A single route can use another place through `run-origin` (`{ runId, value }`; empty or equal to the company default clears `run.origin`). `companyDepot(state)` and `runOrigin(state, run)` in `src/domain/delivery-runs.ts` resolve the effective place; route measuring, shortest order, the driver sheet and the quote transport estimate send it as `origin` (trimmed, 1–200 chars) to `/api/maps/route` and `/api/maps/optimize`. Without `origin` the server uses `Sivice`. The address field offers Mapy.com suggestions like other address fields.

## Time windows in sorting

`/api/maps/optimize` also accepts `windows` (one `{ from, to }` HH:MM or null per place), `departure` (HH:MM, default 07:00) and `serviceMinutes` (0–240, default 15). With at least one window it uses `timedOrder`: dynamic programming over (visited stops, last stop) that keeps the pair (total minutes late, time) and prefers less lateness, then the earliest finish (including the way back for round trips). The driver waits when early. It is a strong heuristic, not a proof of optimality. The answer adds `arrivals` (HH:MM per stop in proposed order), `late` (place indices still late) and `currentLate`. Without windows the exact shortest order (`bestOrder`) is used as before.

## Split among vehicles

`POST /api/maps/split` takes `places` (2–40), `kgs` (same length), `capacities` (1–10 vehicles, 0 = no limit) and optional `origin`; it geocodes every place (4 credits each) and returns `groups` (place indices per vehicle), `kg` per vehicle and `unassigned`. See docs/DELIVERY_RUNS.md.

## Interactive map

After **Spočítat přes Mapy.com**, **Zobrazit mapu** replaces the static picture with a Leaflet map (loaded on demand, `src/features/deliveries/route-map.tsx`): route line, S + numbered markers, zoom and pan. Tiles (basic mapset, 256 px, 1 credit each) load through `GET /api/maps/tile/{z}/{x}/{y}?exp=&sig=` (`src/server/maps/tiles.ts`): `/api/maps/route` returns a token signed with HMAC-SHA256 keyed by `MAPY_API_KEY`, valid 2–3 hours with the expiry rounded to the hour so URLs repeat and the browser cache (private, one week) saves credits. The proxy needs no session lookup per tile, checks token and tile coordinates (zoom ≤ 19) and never exposes the key. Attribution: Mapy.com logo (`https://api.mapy.com/img/api/logo.svg`, 30 px, link to mapy.com) and "© Seznam.cz a.s. a další" linking to https://api.mapy.com/copyright, as required by the attribution rules.
