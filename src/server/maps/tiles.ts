import { createHmac, timingSafeEqual } from "node:crypto";

/** Tile links stay valid 2–3 hours; the expiry is rounded to the hour so
 * repeated measurements reuse the same tile URLs (and the browser cache). */
const lifetimeSeconds = 3 * 60 * 60;
const maxZoom = 19;

const sign = (key: string, exp: number) =>
  createHmac("sha256", key).update(`mapy-tiles:${exp}`).digest("base64url");

/**
 * Short-lived permission to load map tiles through the server, handed out
 * with a measured route (that call already checked the session). Tiles then
 * need no session lookup each, and the Mapy.com key never reaches the browser.
 */
export function tileToken(key: string, now = Date.now()) {
  const exp = (Math.floor(now / 3_600_000) + 3) * 3600;
  return { exp, sig: sign(key, exp) };
}

export function validTileToken(
  key: string,
  exp: string | null,
  sig: string | null,
  now = Date.now(),
) {
  if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
  const expires = Number(exp);
  if (expires < now / 1000 || expires > now / 1000 + lifetimeSeconds + 60)
    return false;
  const expected = Buffer.from(sign(key, expires));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** GET /api/maps/tile/z/x/y?exp=&sig=: one 256 px tile of the basic Mapy.com map. */
export async function handleMapyTile(
  request: Request,
  params: { z: string; x: string; y: string },
  options: { key: string | null; fetcher?: typeof fetch },
) {
  const fail = (status: number) =>
    new Response(null, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  if (!options.key) return fail(503);
  const url = new URL(request.url);
  if (
    !validTileToken(
      options.key,
      url.searchParams.get("exp"),
      url.searchParams.get("sig"),
    )
  )
    return fail(403);
  const [z, x, y] = [params.z, params.x, params.y].map((value) =>
    /^\d{1,7}$/.test(value) ? Number(value) : -1,
  );
  if (z < 0 || z > maxZoom || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z)
    return fail(400);
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(
      `https://api.mapy.com/v1/maptiles/basic/256/${z}/${x}/${y}?${new URLSearchParams({ lang: "cs", apikey: options.key })}`,
      { signal: AbortSignal.timeout(10_000) },
    );
  } catch {
    return fail(502);
  }
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.startsWith("image/")) return fail(502);
  return new Response(await response.arrayBuffer(), {
    headers: {
      "Content-Type": type,
      // Browser keeps tiles a week, so panning back costs no credits.
      "Cache-Control": "private, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
