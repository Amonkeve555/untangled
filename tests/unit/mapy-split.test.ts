import { test } from "node:test";
import assert from "node:assert/strict";
import { splitStops } from "../../src/domain/mapy";
import { handleMapySplit } from "../../src/server/maps/mapy";

const yard = { lon: 16.78, lat: 49.2 };
// Two clusters: north (lat +) and south (lat -) of the yard.
const north = [0.1, 0.12, 0.14].map((d) => ({
  lon: yard.lon + d / 10,
  lat: yard.lat + d,
  kg: 300,
}));
const south = [0.1, 0.12].map((d) => ({
  lon: yard.lon - d / 10,
  lat: yard.lat - d,
  kg: 300,
}));

test("splitStops keeps neighbours together and respects payload", () => {
  const stops = [north[0], south[0], north[1], south[1], north[2]];
  const result = splitStops(yard, stops, [1000, 1000]);
  const sets = result.groups.map((group) => [...group].sort());
  assert.deepEqual(
    sets.sort((a, b) => a[0] - b[0]),
    [
      [0, 2, 4],
      [1, 3],
    ],
  );
  assert.deepEqual(result.unassigned, []);
  // Too little payload: what does not fit stays aside.
  const small = splitStops(yard, stops, [600]);
  assert.equal(small.groups[0].length, 2);
  assert.equal(small.kg[0], 600);
  assert.equal(small.unassigned.length, 3);
  // 0 = no payload set: everything fits one vehicle.
  assert.equal(splitStops(yard, stops, [0]).groups[0].length, 5);
  // A load heavier than any vehicle is never assigned.
  const heavy = splitStops(yard, [{ ...north[0], kg: 5000 }, north[1]], [1000]);
  assert.deepEqual(heavy.unassigned, [0]);
  assert.deepEqual(heavy.groups[0], [1]);
});

const request = (body: unknown) =>
  new Request("http://localhost/api/maps/split", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
      host: "localhost",
    },
    body: JSON.stringify(body),
  });
const coords: Record<string, { lon: number; lat: number }> = {
  Sivice: yard,
  A: north[0],
  B: south[0],
  C: north[1],
};
const options = {
  key: "test-key",
  signedIn: async () => true,
  fetcher: (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/v1/geocode");
    const hit = coords[url.searchParams.get("query")!];
    return Response.json({
      items: [{ name: "x", location: "Česko", position: hit }],
    });
  }) as typeof fetch,
};

test("split endpoint geocodes and validates input", async () => {
  const response = await handleMapySplit(
    request({
      places: ["A", "B", "C"],
      kgs: [100, 100, 100],
      capacities: [1000, 1000],
    }),
    options,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  // Everything fits the first vehicle, so the second one stays free.
  assert.deepEqual(
    body.groups.map((group: number[]) => [...group].sort()),
    [[0, 1, 2], []],
  );
  assert.deepEqual(body.kg, [300, 0]);
  for (const bad of [
    { places: ["A", "B"], kgs: [1], capacities: [1000] },
    { places: ["A", "B"], kgs: [1, 1], capacities: [] },
    { places: ["A"], kgs: [1], capacities: [1000] },
    { places: ["A", "B"], kgs: [1, -1], capacities: [1000] },
  ]) {
    const refused = await handleMapySplit(request(bad), options);
    assert.equal(refused.status, 400);
  }
});
