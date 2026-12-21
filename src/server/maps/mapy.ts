import {
  bestOrder,
  clockMinutes,
  mapyOptimizeRequestSchema,
  mapySplitRequestSchema,
  splitStops,
  type MapySplitRequest,
  minutesClock,
  simulateTimes,
  timedOrder,
  type MapyOptimizeRequest,
  type TimeWindow,
  deliveryOrigin,
  mapyRouteRequestSchema,
  mapySuggestRequestSchema,
  mapyWebRouteUrl,
  metersToKm,
  routePoints,
  routeLine,
  simplifyLine,
  routeQuery,
  staticMapQuery,
  suggestionValue,
  type MapyPoint,
  type MapyRouteRequest,
  type MapySuggestRequest,
} from "@/domain/mapy";
import { z } from "zod";
import { tileToken } from "./tiles";
import { sameOrigin } from "@/server/supabase/config";

const api = "https://api.mapy.com/v1";

export function readMapyKey(
  env: Record<string, string | undefined> = process.env,
) {
  const key = env.MAPY_API_KEY?.trim();
  return key ? key : null;
}

class MapyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function callMapy(
  fetcher: typeof fetch,
  path: string,
  params: URLSearchParams,
  key: string,
) {
  params.set("apikey", key);
  let response: Response;
  try {
    response = await fetcher(`${api}${path}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new MapyError("Mapy.com teď neodpovídají. Zkuste to za chvíli.", 502);
  }
  if (response.status === 401 || response.status === 403)
    throw new MapyError(
      "Mapy.com odmítly API klíč. Zkontrolujte MAPY_API_KEY ve Vercelu.",
      502,
    );
  if (response.status === 429)
    throw new MapyError(
      "Vyčerpaný limit Mapy.com. Zkuste to později nebo zkontrolujte kredity.",
      429,
    );
  if (!response.ok)
    throw new MapyError(
      "Mapy.com trasu nespočítaly. Zkontrolujte adresy zastávek.",
      502,
    );
  return (await response.json()) as unknown;
}

async function geocode(
  fetcher: typeof fetch,
  key: string,
  query: string,
): Promise<MapyPoint> {
  const data = (await callMapy(
    fetcher,
    "/geocode",
    new URLSearchParams({ query, lang: "cs", limit: "1" }),
    key,
  )) as {
    items?: {
      name?: unknown;
      location?: unknown;
      position?: { lon?: unknown; lat?: unknown };
    }[];
  };
  const item = data.items?.[0];
  const lon = item?.position?.lon,
    lat = item?.position?.lat;
  if (typeof lon !== "number" || typeof lat !== "number")
    throw new MapyError(`Adresu „${query}“ Mapy.com nenašly.`, 422);
  const label = [item?.name, item?.location]
    .filter((part) => typeof part === "string" && part)
    .join(", ");
  return { query, label: label || query, lon, lat };
}

const maxImageBytes = 3_000_000;

/** Route picture from the static map API; the km result stays usable if it fails. */
async function staticMap(
  fetcher: typeof fetch,
  key: string,
  points: MapyPoint[],
  geometry: unknown,
) {
  const params = staticMapQuery(points, routeLine(geometry));
  params.set("apikey", key);
  try {
    const response = await fetcher(`${api}/static/map?${params}`, {
      headers: { Accept: "image/png" },
      signal: AbortSignal.timeout(10_000),
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(type.split(";")[0]))
      return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > maxImageBytes) return null;
    return `data:${type.split(";")[0]};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

type MapyOptions = {
  key: string | null;
  fetcher?: typeof fetch;
  signedIn: () => Promise<boolean>;
};
/** Shared checks for the Mapy.com endpoints; `compute` runs only for valid, signed-in requests. */
async function handleMapy<T>(
  request: Request,
  options: MapyOptions,
  compute: (input: T, fetcher: typeof fetch, key: string) => Promise<unknown>,
  schema: z.ZodType<T> = mapyRouteRequestSchema as unknown as z.ZodType<T>,
  invalid = "Neplatný seznam zastávek.",
) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!sameOrigin(request))
    return reply({ error: "Neplatný původ požadavku." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({ error: "Neplatný požadavek." }, 415);
  if (!(await options.signedIn()))
    return reply({ error: "Přihlaste se znovu." }, 401);
  if (!options.key)
    return reply(
      {
        error:
          "Mapy.com nejsou nastavené. Doplňte MAPY_API_KEY ve Vercelu a nasaďte znovu.",
      },
      503,
    );
  const text = await request.text();
  if (text.length > 8000)
    return reply({ error: "Požadavek je příliš velký." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply({ error: "Neplatný požadavek." }, 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return reply({ error: invalid }, 400);
  try {
    return reply(
      await compute(parsed.data, options.fetcher ?? fetch, options.key),
    );
  } catch (error) {
    if (error instanceof MapyError)
      return reply({ error: error.message }, error.status);
    return reply({ error: "Mapy.com teď neodpověděly. Zkuste to znovu." }, 502);
  }
}

const geocodeAll = (
  fetcher: typeof fetch,
  key: string,
  places: string[],
  origin = deliveryOrigin,
) =>
  Promise.all([origin, ...places].map((place) => geocode(fetcher, key, place)));

/** POST /api/maps/route: geocode stops and measure the car route from the departure point. */
export const handleMapyRoute = (request: Request, options: MapyOptions) =>
  handleMapy<MapyRouteRequest>(
    request,
    options,
    async (input, fetcher, key) => {
      const [origin, ...stops] = await geocodeAll(
        fetcher,
        key,
        input.places,
        input.origin,
      );
      const points = routePoints(origin, stops, input.roundTrip);
      const route = (await callMapy(
        fetcher,
        "/routing/route",
        routeQuery(points),
        key,
      )) as { length?: unknown; duration?: unknown; geometry?: unknown };
      if (typeof route.length !== "number" || route.length < 0)
        throw new MapyError("Mapy.com nevrátily délku trasy.", 502);
      return {
        km: metersToKm(route.length),
        minutes:
          typeof route.duration === "number"
            ? Math.round(route.duration / 60)
            : 0,
        roundTrip: input.roundTrip,
        points,
        webUrl: mapyWebRouteUrl(points),
        mapImage: await staticMap(fetcher, key, points, route.geometry),
        line: simplifyLine(routeLine(route.geometry), 500),
        tiles: tileToken(key),
      };
    },
  );

/** Full duration/length matrix, fetched in row chunks (Mapy.com allows 100 cells per call). */
async function travelMatrix(
  fetcher: typeof fetch,
  key: string,
  points: MapyPoint[],
) {
  const all = points.map((point) => `${point.lon},${point.lat}`).join(";");
  const rows = Math.max(1, Math.floor(100 / points.length));
  const chunks: MapyPoint[][] = [];
  for (let i = 0; i < points.length; i += rows)
    chunks.push(points.slice(i, i + rows));
  const results = await Promise.all(
    chunks.map((chunk) =>
      callMapy(
        fetcher,
        "/routing/matrix-m",
        new URLSearchParams({
          starts: chunk.map((point) => `${point.lon},${point.lat}`).join(";"),
          ends: all,
          routeType: "car_fast",
        }),
        key,
      ),
    ),
  );
  const matrix = results.flatMap(
    (result) =>
      ((result as { matrix?: unknown }).matrix ?? []) as {
        length?: number;
        duration?: number;
      }[][],
  );
  if (
    matrix.length !== points.length ||
    matrix.some((row) => !Array.isArray(row) || row.length !== points.length)
  )
    throw new MapyError("Mapy.com nevrátily vzdálenosti mezi zastávkami.", 502);
  matrix.forEach((row, from) =>
    row.forEach((cell, to) => {
      if (
        from !== to &&
        (typeof cell?.duration !== "number" ||
          typeof cell?.length !== "number" ||
          cell.duration < 0 ||
          cell.length < 0)
      )
        throw new MapyError(
          `Mezi „${points[from].query}“ a „${points[to].query}“ Mapy.com nenašly cestu.`,
          422,
        );
    }),
  );
  return {
    duration: matrix.map((row) => row.map((cell) => cell.duration ?? 0)),
    length: matrix.map((row) => row.map((cell) => cell.length ?? 0)),
  };
}

/** POST /api/maps/optimize: fastest stop order from the departure point (exact for up to 15 stops). */
export const handleMapyOptimize = (request: Request, options: MapyOptions) =>
  handleMapy<MapyOptimizeRequest>(
    request,
    options,
    async (input, fetcher, key) => {
      if (input.places.length < 2)
        throw new MapyError(
          "Seřadit lze trasu se dvěma a více zastávkami.",
          400,
        );
      const points = await geocodeAll(fetcher, key, input.places, input.origin);
      const matrix = await travelMatrix(fetcher, key, points);
      const windows: TimeWindow[] = (input.windows ?? []).map((window) =>
        window
          ? { from: clockMinutes(window.from), to: clockMinutes(window.to) }
          : null,
      );
      const timed = windows.some(Boolean);
      const start = clockMinutes(input.departure ?? "07:00"),
        service = input.serviceMinutes ?? 15;
      const order = timed
        ? timedOrder(matrix.duration, windows, start, service, input.roundTrip)
        : bestOrder(matrix.duration, input.roundTrip);
      const path = [0, ...order, ...(input.roundTrip ? [0] : [])];
      const sum = (table: number[][]) =>
        path.slice(1).reduce((total, to, i) => total + table[path[i]][to], 0);
      const stops = input.places.map((_, i) => i + 1);
      const current = [0, ...stops, ...(input.roundTrip ? [0] : [])];
      const currentSeconds = current
        .slice(1)
        .reduce((total, to, i) => total + matrix.duration[current[i]][to], 0);
      const times = timed
        ? simulateTimes(matrix.duration, windows, order, start, service)
        : null;
      return {
        order: order.map((index) => index - 1),
        km: metersToKm(sum(matrix.length)),
        minutes: Math.round(sum(matrix.duration) / 60),
        savedMinutes: Math.max(
          0,
          Math.round((currentSeconds - sum(matrix.duration)) / 60),
        ),
        roundTrip: input.roundTrip,
        ...(times && {
          arrivals: times.arrivals.map(minutesClock),
          late: times.late.map((node) => node - 1),
          currentLate: simulateTimes(
            matrix.duration,
            windows,
            stops,
            start,
            service,
          ).late.length,
        }),
      };
    },
    mapyOptimizeRequestSchema,
  );

/** POST /api/maps/split: proposes which unscheduled stops go into which vehicle. */
export const handleMapySplit = (request: Request, options: MapyOptions) =>
  handleMapy<MapySplitRequest>(
    request,
    options,
    async (input, fetcher, key) => {
      const [origin, ...points] = await geocodeAll(
        fetcher,
        key,
        input.places,
        input.origin,
      );
      return splitStops(
        origin,
        points.map((point, i) => ({ ...point, kg: input.kgs[i] })),
        input.capacities,
      );
    },
    mapySplitRequestSchema,
  );

/** POST /api/maps/suggest: address suggestions while typing (Czech addresses and places). */
export const handleMapySuggest = (request: Request, options: MapyOptions) =>
  handleMapy(
    request,
    options,
    async (input: MapySuggestRequest, fetcher, key) => {
      const params = new URLSearchParams({
        query: input.query,
        lang: "cs",
        limit: "6",
        locality: "cz",
      });
      for (const type of [
        "regional.address",
        "regional.street",
        "regional.municipality",
        "regional.municipality_part",
        "poi",
      ])
        params.append("type", type);
      const data = (await callMapy(fetcher, "/suggest", params, key)) as {
        items?: { name?: unknown; location?: unknown; zip?: unknown }[];
      };
      const items = (data.items ?? []).flatMap((item) => {
        if (typeof item.name !== "string" || !item.name) return [];
        const location = typeof item.location === "string" ? item.location : "";
        const zip = typeof item.zip === "string" ? item.zip : "";
        return [
          {
            name: item.name,
            location,
            zip,
            value: suggestionValue(item.name, location, zip),
          },
        ];
      });
      return { items };
    },
    mapySuggestRequestSchema,
    "Neplatný dotaz na adresu.",
  );
