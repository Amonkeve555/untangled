import { z } from "zod";
import type { DemoState } from "@/demo/schema";
import { caseRecord, getProducts } from "@/demo/case-adapter";
import { mailThread, plainSubject, splitQuoted } from "./mail-thread";

/**
 * Lines for a calculation read by the AI from the customer's messages. The answer of the
 * model is untrusted text: only goods of the company's own catalogue and valid quantities
 * get through, prices always come from the catalogue and a person adds the lines
 * (docs/AI_CONNECTION.md).
 */
export interface QuoteProposal {
  lines: {
    productId: string;
    /** Name and unit from the catalogue. */
    name: string;
    unit: string;
    /** Null when the customer gave no usable amount. */
    quantity: number | null;
    /** What in the messages the line comes from. */
    reason: string;
  }[];
  /** Asked for, but not in the catalogue. */
  missing: string[];
  /** Place of delivery named by the customer. */
  place: string;
  /** What to ask the customer before the price is final. */
  questions: string[];
}
/** Limits of one proposal and of what the model gets to read. */
export const MAX_PROPOSED_LINES = 20;
const MAX_CATALOG = 300,
  MAX_CONVERSATION = 8000;

/** Data for the model: the customer's words and names of goods, never prices or addresses. */
export function proposalInput(source: DemoState, quoteId: string) {
  const record = caseRecord(source, quoteId);
  if (!record) return null;
  const { state, quote, mail } = record;
  let room = MAX_CONVERSATION;
  const messages = mailThread(state, mail.id)
    .reverse()
    .flatMap((item) => {
      const text = splitQuoted(item.body).text.trim().slice(0, room);
      room -= text.length;
      return text ? [text] : [];
    })
    .reverse();
  return {
    subject: plainSubject(quote.subject).slice(0, 300),
    messages,
    catalog: getProducts(state)
      .slice(0, MAX_CATALOG)
      .map(({ id, name, unit }) => ({ id, name: name.slice(0, 200), unit })),
  };
}

const text = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim().slice(0, max));
const answerSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().max(200).nullish(),
        name: text(200).catch(""),
        quantity: z.number().nullish().catch(null),
        reason: text(200).catch(""),
      }),
    )
    .max(100),
  place: text(300).nullish().catch(""),
  questions: z.array(text(200)).max(20).catch([]),
});

/** The JSON object in a model answer, also when it is wrapped in a code block or a sentence. */
function jsonObject(answer: string): unknown {
  const start = answer.indexOf("{"),
    end = answer.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON");
  return JSON.parse(answer.slice(start, end + 1));
}

/** Turns the model's answer into a proposal; throws when it is not usable at all. */
export function readProposal(state: DemoState, answer: string): QuoteProposal {
  const { items, place, questions } = answerSchema.parse(jsonObject(answer));
  const products = new Map(
    getProducts(state).map((product) => [product.id, product]),
  );
  const lines: QuoteProposal["lines"] = [],
    missing: string[] = [];
  for (const item of items) {
    const product = products.get(item.productId ?? "");
    if (!product) {
      if (item.name && !missing.includes(item.name)) missing.push(item.name);
      continue;
    }
    // One product is one line; the model repeats itself when a customer does.
    if (lines.some((line) => line.productId === product.id)) continue;
    const quantity =
      item.quantity && item.quantity > 0 && item.quantity <= 1_000_000
        ? Math.round(item.quantity * 10_000) / 10_000 || null
        : null;
    lines.push({
      productId: product.id,
      name: product.name,
      unit: product.unit,
      quantity,
      reason: item.reason,
    });
  }
  return {
    lines: lines.slice(0, MAX_PROPOSED_LINES),
    missing: missing.slice(0, MAX_PROPOSED_LINES),
    place: place ?? "",
    questions: questions.filter(Boolean).slice(0, 5),
  };
}
