import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState } from "../../src/demo/schema";
import { getProducts, lineProduct } from "../../src/demo/case-adapter";
import { ensureDemoQuote } from "../../src/domain/inbox";
import { applyCaseCommand, transportProduct } from "../../src/domain/cases";

const transportLines = (state: ReturnType<typeof createDemoState>) =>
  state.quotes
    .find((quote) => quote.id === "N-1001")!
    .lines.filter((line) => lineProduct(line, state).id === "delivery");

test("transport command adds or updates one per-km line from the Mapy.com distance", () => {
  let state = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  const before = transportLines(state).length;
  state = applyCaseCommand(state, {
    kind: "transport",
    quoteId: "N-1001",
    km: "47,3",
  });
  const after = transportLines(state);
  assert.equal(after.length, Math.max(1, before));
  assert.equal(after[0].qty, 47.3);
  assert.equal(after[0].price, transportProduct(state)!.price);
  state = applyCaseCommand(state, {
    kind: "transport",
    quoteId: "N-1001",
    km: "12",
  });
  assert.equal(transportLines(state).length, after.length);
  assert.equal(transportLines(state)[0].qty, 12);
  assert.match(
    JSON.stringify(
      (
        state.quotes.find((quote) => quote.id === "N-1001") as {
          events?: unknown;
        }
      ).events,
    ),
    /Doprava 12 km podle Mapy\.com/,
  );
  for (const km of ["0", "-5", "abc", "20000"])
    assert.throws(() =>
      applyCaseCommand(state, { kind: "transport", quoteId: "N-1001", km }),
    );
  const approved = applyCaseCommand(state, {
    kind: "approve-quote",
    quoteId: "N-1001",
  });
  assert.throws(
    () =>
      applyCaseCommand(approved, {
        kind: "transport",
        quoteId: "N-1001",
        km: "30",
      }),
    /uzamčená/,
  );
});

test("a catalog without a per-km item refuses the transport command", () => {
  let state = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  state = {
    ...state,
    products: getProducts(state)
      .filter((product) => product.unit !== "km")
      .map((product) => {
        const copy: Partial<typeof product> = { ...product };
        delete copy.legacyIndex;
        return copy as Omit<typeof product, "legacyIndex">;
      }),
  };
  assert.equal(transportProduct(state), null);
  assert.throws(
    () =>
      applyCaseCommand(state, {
        kind: "transport",
        quoteId: "N-1001",
        km: "5",
      }),
    /chybí doprava za kilometr/,
  );
});
