"use client";
import Link from "next/link";
import { useState } from "react";
import type { CaseViewProps } from "./types";
import { Button } from "@/components/ui";
import { lineProduct } from "@/demo/case-adapter";
import type { QuoteProposal } from "@/domain/quote-proposal";
import { useAiConnection } from "@/features/ai/client";

type Row = QuoteProposal["lines"][number] & { qty: string; use: boolean };
type Review = Omit<QuoteProposal, "lines"> & { rows: Row[]; usePlace: boolean };

/**
 * Reads the customer's messages with AI and offers lines from the company's own goods.
 * Nothing changes until the person checks the amounts and adds them.
 */
export function AiLines({
  state,
  quoteId,
  quote,
  blocked,
  run,
}: CaseViewProps) {
  const ai = useAiConnection();
  const [review, setReview] = useState<Review | null>(null);
  if (!ai.status?.enabled || ai.status.mode !== "hosted") return null;
  const propose = async () => {
    setReview(null);
    const proposal = await ai.propose(quoteId);
    if (!proposal) return;
    const used = new Set(
      quote.lines.map((line) => lineProduct(line, state).id),
    );
    setReview({
      ...proposal,
      // Goods already in the calculation are offered, not added twice by default.
      rows: proposal.lines.map((line) => ({
        ...line,
        qty:
          line.quantity === null ? "" : String(line.quantity).replace(".", ","),
        reason: used.has(line.productId)
          ? `V kalkulaci už je. ${line.reason}`
          : line.reason,
        use: line.quantity !== null && !used.has(line.productId),
      })),
      usePlace: !quote.place.trim(),
    });
  };
  const change = (productId: string, patch: Partial<Row>) =>
    setReview(
      (current) =>
        current && {
          ...current,
          rows: current.rows.map((row) =>
            row.productId === productId ? { ...row, ...patch } : row,
          ),
        },
    );
  const chosen = review?.rows.filter((row) => row.use) ?? [];
  const place =
    review?.place && review.place !== quote.place.trim() ? review.place : "";
  const usePlace = !!place && !!review?.usePlace;
  const add = async () => {
    if (
      chosen.length &&
      !(await run(
        {
          kind: "add-lines",
          quoteId,
          lines: chosen.map(({ productId, qty }) => ({ productId, qty })),
        },
        "Položky jsou v kalkulaci. Zkontrolujte množství a ceny.",
      ))
    )
      return;
    if (
      usePlace &&
      !(await run(
        { kind: "place", quoteId, value: place },
        chosen.length
          ? "Položky a místo dodání jsou v kalkulaci. Zkontrolujte množství a ceny."
          : "Místo dodání je v kalkulaci.",
      ))
    )
      return;
    setReview(null);
  };
  return (
    <div className="ai-lines">
      <div className="ai-lines-head">
        <p>
          <strong>
            <span aria-hidden="true">✦</span> Položky z e-mailu
          </strong>
          AI přečte zprávy zákazníka a navrhne položky z vašeho ceníku. Sama nic
          nepřidá.
        </p>
        <Button
          primary={!quote.lines.length && !review}
          disabled={blocked || ai.pending}
          onClick={() => void propose()}
        >
          {ai.pending
            ? "Čtu e-mail…"
            : review
              ? "Navrhnout znovu"
              : "Navrhnout položky"}
        </Button>
      </div>
      {ai.error && (
        <p className="case-error" role="alert">
          {ai.error}
        </p>
      )}
      {review && (
        <div
          className="ai-lines-review"
          role="group"
          aria-label="Návrh položek"
        >
          {review.rows.map((row) => (
            <div className="ai-line" key={row.productId}>
              <label className="ai-line-use">
                <input
                  type="checkbox"
                  checked={row.use}
                  onChange={(event) =>
                    change(row.productId, { use: event.target.checked })
                  }
                />
                <span>
                  <strong>{row.name}</strong>
                  {row.reason && <small>{row.reason}</small>}
                </span>
              </label>
              <label className="ai-line-qty">
                <span className="sr-only">Množství {row.name}</span>
                <input
                  inputMode="decimal"
                  maxLength={30}
                  placeholder="Doplňte"
                  value={row.qty}
                  onChange={(event) =>
                    change(row.productId, {
                      qty: event.target.value,
                      use: !!event.target.value.trim(),
                    })
                  }
                />
                {row.unit}
              </label>
            </div>
          ))}
          {place && (
            <label className="ai-line-use">
              <input
                type="checkbox"
                checked={review.usePlace}
                onChange={(event) =>
                  setReview({ ...review, usePlace: event.target.checked })
                }
              />
              <span>
                <strong>Místo dodání: {place}</strong>
                {quote.place.trim() && (
                  <small>Teď je v kalkulaci {quote.place}</small>
                )}
              </span>
            </label>
          )}
          {!review.rows.length && !place && (
            <p>Ve zprávách není nic, co máte v ceníku.</p>
          )}
          {review.missing.length > 0 && (
            <p>
              V ceníku není: {review.missing.join(", ")}.{" "}
              <Link href="/inventory">Přidat do ceníku ↗</Link>
            </p>
          )}
          {review.questions.length > 0 && (
            <>
              <p>Na co se zákazníka doptat:</p>
              <ul>
                {review.questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            </>
          )}
          <div className="case-actions">
            <Button
              primary
              disabled={
                blocked ||
                (!chosen.length && !usePlace) ||
                chosen.some((row) => !row.qty.trim())
              }
              onClick={() => void add()}
            >
              {chosen.length
                ? `Přidat do kalkulace (${chosen.length})`
                : "Přidat do kalkulace"}
            </Button>
            <Button onClick={() => setReview(null)}>Zahodit návrh</Button>
          </div>
        </div>
      )}
    </div>
  );
}
