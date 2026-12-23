import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMapyRoute, readMapyKey } from "../../src/server/maps/mapy";
import {
  kmInput,
  metersToKm,
  simplifyLine,
  staticMapQuery,
} from "../../src/domain/mapy";

const request = (body: unknown, origin = "http://localhost") =>
  new Request("http://localhost/api/maps/route", {
    method: "POST",
    headers: { "content-type": "application/json", origin, host: "localhost" },
    body: JSON.stringify(body),
  });
const places: Record<string, [number, number]> = {
  Sivice: [16.78, 49.2],
  "Brno, Masarykova 1": [16.61, 49.19],
  Blansko: [16.64, 49.36],
};
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function fakeMapy(calls: URL[], routeStatus = 200, mapStatus = 200) {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname === "/v1/geocode") {
      const hit = places[url.searchParams.get("query")!];
      return Response.json({
        items: hit
          ? [
              {
                name: url.searchParams.get("query"),
                location: "Česko",
                position: { lon: hit[0], lat: hit[1] },
              },
            ]
          : [],
      });
    }
    if (url.pathname === "/v1/static/map")
      return new Response(png, {
        status: mapStatus,
        headers: { "content-type": "image/png" },
      });
    return Response.json(
      {
        length: 47_349,
        duration: 3_000,
        geometry: {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [16.78, 49.2],
              [16.61, 49.19],
              [16.64, 49.36],
              [16.78, 49.2],
            ],
          },
        },
      },
      { status: routeStatus },
    );
  }) as typeof fetch;
}
const options = (calls: URL[], extra = {}) => ({
  key: "test-key",
  fetcher: fakeMapy(calls),
  signedIn: async () => true,
  ...extra,
});

test("measures a round trip from Sivice through the stops in order", async () => {
  const calls: URL[] = [];
  const response = await handleMapyRoute(
    request({ places: ["Brno, Masarykova 1", "Blansko"], roundTrip: true }),
    options(calls),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.km, 47.3);
  assert.equal(data.minutes, 50);
  assert.deepEqual(
    data.points.map((point: { query: string }) => point.query),
    ["Sivice", "Brno, Masarykova 1", "Blansko", "Sivice"],
  );
  const route = calls.find((url) => url.pathname === "/v1/routing/route")!;
  assert.equal(route.searchParams.get("start"), "16.78,49.2");
  assert.equal(route.searchParams.get("end"), "16.78,49.2");
  assert.equal(route.searchParams.get("waypoints"), "16.61,49.19;16.64,49.36");
  assert.equal(route.searchParams.get("apikey"), "test-key");
  assert.ok(data.webUrl.startsWith("https://mapy.com/fnc/v1/route?"));
  assert.ok(!data.webUrl.includes("test-key"));
  assert.ok(!JSON.stringify(data).includes("test-key"));
  assert.equal(
    data.mapImage,
    `data:image/png;base64,${png.toString("base64")}`,
  );
  const map = calls.find((url) => url.pathname === "/v1/static/map")!;
  assert.deepEqual(map.searchParams.getAll("lon"), ["16.61", "16.78"]);
  assert.deepEqual(map.searchParams.getAll("lat"), ["49.19", "49.36"]);
  assert.deepEqual(
    map.searchParams.getAll("markers").map((marker) => marker.split(";")[2]),
    ["label:S", "label:1", "label:2"],
  );
  assert.match(map.searchParams.get("shapes")!, /path:\[\(16\.78,49\.2;/);
  // Interactive map: the route line and a signed tile token, never the key.
  assert.deepEqual(data.line[0], [16.78, 49.2]);
  assert.equal(typeof data.tiles.exp, "number");
  assert.equal(typeof data.tiles.sig, "string");
});

test("a failed map picture still returns the kilometers", async () => {
  const response = await handleMapyRoute(
    request({ places: ["Blansko"], roundTrip: true }),
    options([], { fetcher: fakeMapy([], 200, 500) }),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.km, 47.3);
  assert.equal(data.mapImage, null);
});

test("long routes are simplified for the map URL", () => {
  const line = Array.from(
    { length: 5000 },
    (_, i) => [16 + i / 1000, 49 + Math.sin(i / 50) / 10] as [number, number],
  );
  const simple = simplifyLine(line, 180);
  assert.ok(simple.length <= 180 && simple.length > 10);
  assert.deepEqual(simple[0], line[0]);
  assert.deepEqual(simple.at(-1), line.at(-1));
  const origin = { query: "Sivice", label: "Sivice", lon: 16, lat: 49 };
  const query = staticMapQuery([origin, origin], line);
  assert.ok(query.toString().length < 8000);
});

test("one-way route ends at the last stop", async () => {
  const calls: URL[] = [];
  const response = await handleMapyRoute(
    request({ places: ["Blansko"], roundTrip: false }),
    options(calls),
  );
  const route = calls.find((url) => url.pathname === "/v1/routing/route")!;
  assert.equal(response.status, 200);
  assert.equal(route.searchParams.get("end"), "16.64,49.36");
  assert.equal(route.searchParams.get("waypoints"), null);
});

test("unknown address, missing key, foreign origin and signed-out callers are refused", async () => {
  const calls: URL[] = [];
  const unknown = await handleMapyRoute(
    request({ places: ["Neexistující 99"], roundTrip: true }),
    options(calls),
  );
  assert.equal(unknown.status, 422);
  assert.match((await unknown.json()).error, /Neexistující 99/);
  assert.equal(
    calls.some((url) => url.pathname === "/v1/routing/route"),
    false,
  );
  const body = { places: ["Blansko"], roundTrip: true };
  assert.equal(
    (await handleMapyRoute(request(body), options([], { key: null }))).status,
    503,
  );
  assert.equal(
    (await handleMapyRoute(request(body, "https://evil.example"), options([])))
      .status,
    403,
  );
  const outside: URL[] = [];
  assert.equal(
    (
      await handleMapyRoute(
        request(body),
        options(outside, { signedIn: async () => false }),
      )
    ).status,
    401,
  );
  assert.equal(outside.length, 0);
});

test("invalid stop lists and provider key errors return safe messages", async () => {
  assert.equal(
    (
      await handleMapyRoute(
        request({ places: [], roundTrip: true }),
        options([]),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handleMapyRoute(
        request({ places: Array(16).fill("Blansko"), roundTrip: true }),
        options([]),
      )
    ).status,
    400,
  );
  const rejected = await handleMapyRoute(
    request({ places: ["Blansko"], roundTrip: true }),
    options([], { fetcher: fakeMapy([], 403) }),
  );
  assert.equal(rejected.status, 502);
  assert.match((await rejected.json()).error, /API klíč/);
});

test("key, kilometers and Czech decimal helpers", () => {
  assert.equal(readMapyKey({ MAPY_API_KEY: "  " }), null);
  assert.equal(readMapyKey({ MAPY_API_KEY: " k " }), "k");
  assert.equal(metersToKm(47_349), 47.3);
  assert.equal(kmInput(47.3), "47,3");
});

test("a custom departure point replaces Sivice at both ends", async () => {
  const calls: URL[] = [];
  const response = await handleMapyRoute(
    request({
      places: ["Brno, Masarykova 1"],
      roundTrip: true,
      origin: "Blansko",
    }),
    options(calls),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(
    data.points.map((point: { query: string }) => point.query),
    ["Blansko", "Brno, Masarykova 1", "Blansko"],
  );
  assert.ok(calls.every((url) => url.searchParams.get("query") !== "Sivice"));
  const tooLong = await handleMapyRoute(
    request({ places: ["Blansko"], roundTrip: true, origin: "x".repeat(201) }),
    options([]),
  );
  assert.equal(tooLong.status, 400);
});
