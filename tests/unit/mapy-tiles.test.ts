import { test } from "node:test";
import assert from "node:assert/strict";
import {
  handleMapyTile,
  tileToken,
  validTileToken,
} from "../../src/server/maps/tiles";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const now = Date.UTC(2026, 11, 21, 18, 20);

test("tile tokens are signed, hour-stable and expire", () => {
  const token = tileToken("key", now);
  assert.deepEqual(tileToken("key", now + 30 * 60_000), token);
  assert.ok(!JSON.stringify(token).includes("key"));
  assert.ok(validTileToken("key", String(token.exp), token.sig, now));
  assert.ok(!validTileToken("other", String(token.exp), token.sig, now));
  assert.ok(!validTileToken("key", String(token.exp + 1), token.sig, now));
  assert.ok(
    !validTileToken("key", String(token.exp), token.sig, now + 4 * 3_600_000),
  );
  assert.ok(!validTileToken("key", null, token.sig, now));
  assert.ok(!validTileToken("key", "abc", token.sig, now));
});

test("tile proxy checks the token and coordinates and hides the key", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(png, { headers: { "content-type": "image/png" } });
  }) as typeof fetch;
  const { exp, sig } = tileToken("secret");
  const get = (
    z: string,
    x: string,
    y: string,
    query = `exp=${exp}&sig=${sig}`,
  ) =>
    handleMapyTile(
      new Request(`http://localhost/api/maps/tile/${z}/${x}/${y}?${query}`),
      { z, x, y },
      { key: "secret", fetcher },
    );
  const ok = await get("10", "560", "350");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/png");
  assert.match(ok.headers.get("cache-control")!, /private, max-age=/);
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), png);
  assert.match(calls[0], /\/v1\/maptiles\/basic\/256\/10\/560\/350\?/);
  assert.equal((await get("10", "560", "350", "exp=1&sig=x")).status, 403);
  assert.equal((await get("2", "4", "0")).status, 400);
  assert.equal((await get("25", "0", "0")).status, 400);
  assert.equal((await get("a", "0", "0")).status, 400);
  assert.equal(calls.length, 1);
  const off = await handleMapyTile(
    new Request("http://localhost/api/maps/tile/1/0/0"),
    { z: "1", x: "0", y: "0" },
    { key: null, fetcher },
  );
  assert.equal(off.status, 503);
});
