import Decimal from "decimal.js";
import { caseRecord, lineProduct } from "@/demo/case-adapter";
import type { DemoQuote, DemoState } from "@/demo/schema";
import { stateChecksum } from "@/demo/state-changes";
import {
  caseTotals,
  discountLabel,
  discountOf,
  formatMoney,
  hasVat,
  vatRate,
} from "./totals";
import { logoData } from "./logo";
import { companyProfile, type CompanyProfile } from "./company";
import { pragueDate, shiftDate } from "./dates";
import {
  isAnswered,
  isLiveId,
  isWrittenInquiry,
  replySentAt,
  senderParts,
} from "./mail-flags";
import { markReplySent, replyEnvelope } from "./mail-sync";
import { plainSubject } from "./mail-thread";

/**
 * Offers for customers. A calculation made from a real e-mail is really sent; one made
 * from a sample message only simulates it. Approving locks the prices of a version,
 * sending is a separate step (docs/OFFERS.md).
 */
export const isRealOffer = (quote: DemoQuote) => isLiveId(quote.mailId);

/** How the current version left for the customer, or null when it has not. */
export function offerSent(quote: DemoQuote) {
  const version = quote.version ?? 1;
  return quote.offers?.findLast((offer) => offer.version === version) ?? null;
}

/** Stage of a calculation in words, the same on every screen. */
export function offerStatus(quote: DemoQuote) {
  return quote.state === "Nabídka odeslána" &&
    isRealOffer(quote) &&
    !offerSent(quote)
    ? "Nabídka schválena"
    : quote.state;
}

/** Everything printed on an offer. Built the same way in the browser and on the server. */
export interface OfferContent {
  /** Warning above a document that must not pass for a real offer. */
  mark: string;
  number: string;
  version: number;
  /** Calendar days in Prague. */
  issued: string;
  validUntil: string;
  supplier: {
    name: string;
    address: string;
    ico: string;
    dic: string;
    phone: string;
    email: string;
    web: string;
  };
  customer: { name: string; email: string };
  subject: string;
  place: string;
  lines: {
    name: string;
    quantity: number;
    unit: string;
    /** Decimal strings in CZK without VAT. */
    price: string;
    net: string;
  }[];
  /** Set when the price has a discount; `subtotal` is the sum of the lines before it. */
  discount: { label: string; subtotal: string; amount: string } | null;
  net: string;
  vat: string;
  vatRate: string;
  gross: string;
  note: string;
  /** Small JPEG (base64) printed above the title, empty without a logo. */
  logo: string;
}

export function offerContent(
  source: DemoState,
  quoteId: string,
  workspaceName: string,
  today = pragueDate(),
): OfferContent {
  const record = caseRecord(source, quoteId);
  if (!record) throw new Error("Kalkulace už není dostupná.");
  const { state, quote, mail } = record;
  const version = quote.version ?? 1;
  const sealed =
    quote.state === "Koncept"
      ? undefined
      : quote.approvedRevisions?.find((item) => item.version === version);
  const sent = offerSent(quote);
  // A document that already left keeps the company details it was sent with.
  const details = sent?.supplier ?? source.companyProfile;
  const profile = companyProfile(details, workspaceName);
  const lines = sealed?.lines ?? quote.lines;
  const taxRate = sealed?.taxRate ?? quote.taxRate;
  const totals = caseTotals({
    lines,
    version,
    discounts: quote.discounts,
    taxRate,
  });
  const discount = discountOf(quote);
  const issued = sealed ? pragueDate(new Date(sealed.approvedAt)) : today;
  return {
    mark: !isRealOffer(quote) ? SAMPLE_MARK : sealed ? "" : DRAFT_MARK,
    number: quote.id,
    version,
    issued,
    validUntil: sent?.validUntil ?? shiftDate(issued, profile.offerDays),
    supplier: {
      name: profile.name,
      address: profile.address,
      ico: profile.ico,
      dic: profile.dic,
      phone: profile.phone,
      email: profile.email,
      web: profile.web,
    },
    customer: {
      name: quote.customer,
      email: replyEnvelope(state, mail.id)?.to ?? senderAddress(mail.from),
    },
    subject: plainSubject(quote.subject),
    place: sealed?.place ?? quote.place,
    lines: lines.map((line, index) => {
      const product = lineProduct(line, state);
      return {
        name: product.name,
        quantity: line.qty,
        unit: product.unit,
        price: new Decimal(line.price).toFixed(),
        net: totals.lineNet[index],
      };
    }),
    discount: discount && {
      label: discountLabel(discount),
      subtotal: totals.subtotal,
      amount: totals.discount,
    },
    net: totals.net,
    vat: totals.vat,
    vatRate: vatRate({ taxRate }),
    gross: totals.gross,
    note: profile.offerNote,
    logo: logoData(source, details?.logoId),
  };
}
const senderAddress = (from: string) => senderParts(from).address ?? "";

/** Fingerprint of a reviewed offer; the server sends only what still matches it. */
export const offerFingerprint = (content: OfferContent) =>
  stateChecksum(content);

const SAMPLE_MARK = "UKÁZKA – smyšlená nabídka, k ničemu nezavazuje";
const DRAFT_MARK = "NÁVRH – nabídka zatím není schválená";
const fileMarks: Record<string, string> = {
  [SAMPLE_MARK]: "-ukazka",
  [DRAFT_MARK]: "-navrh",
};
export const offerFileName = (
  content: Pick<OfferContent, "number" | "version" | "mark">,
) =>
  `Nabidka-${content.number}${content.version > 1 ? `-revize-${content.version}` : ""}${fileMarks[content.mark] ?? ""}.pdf`;

export const offerDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", {
    timeZone: "UTC",
  });

const finalPrice = (content: OfferContent) =>
  formatMoney(content.gross) + (hasVat(content.vatRate) ? " včetně DPH" : "");

/** Suggested text of the e-mail; the person edits it before sending. */
export function offerMessage(content: OfferContent) {
  return [
    "Dobrý den,",
    "",
    `v příloze posíláme ${content.version > 1 ? "upravenou " : ""}cenovou nabídku ${content.number}. Celková cena je ${finalPrice(content)} a nabídka platí do ${offerDay(content.validUntil)}.`,
    "",
    "Pokud vám vyhovuje, stačí odpovědět na tento e-mail.",
    "",
    "S pozdravem",
    content.supplier.name,
    ...(content.supplier.phone ? [content.supplier.phone] : []),
  ].join("\n");
}

/** Suggested text that asks about an offer nobody answered; the person edits it before sending. */
export function reminderMessage(
  content: OfferContent,
  sentAt: string,
  today = pragueDate(),
) {
  const until = offerDay(content.validUntil);
  return [
    "Dobrý den,",
    "",
    `dne ${offerDay(pragueDate(new Date(sentAt)))} jste od nás dostali cenovou nabídku ${content.number} na ${finalPrice(content)}. Vyhovuje vám, nebo na ní máme něco upravit?`,
    "",
    content.validUntil < today
      ? `Nabídka platila do ${until}, pro připomenutí ji posíláme znovu v příloze. Pokud máte zájem, dejte nám vědět a potvrdíme vám aktuální cenu.`
      : `Nabídka platí do ${until}. Pro jistotu ji posíláme znovu v příloze.`,
    "",
    "S pozdravem",
    content.supplier.name,
    ...(content.supplier.phone ? [content.supplier.phone] : []),
  ].join("\n");
}

/** The approved current version of a real offer, or a reason why it cannot be sent. */
export function sendableOffer(
  source: DemoState,
  quoteId: string,
  version: number,
) {
  const record = caseRecord(source, quoteId);
  if (!record) throw new Error("Kalkulace už není dostupná.");
  const { quote, mail } = record;
  if (!isRealOffer(quote))
    throw new Error("Ukázková nabídka se zákazníkovi neposílá.");
  const sealed = quote.approvedRevisions?.find(
    (item) => item.version === version,
  );
  if (quote.state === "Koncept" || (quote.version ?? 1) !== version || !sealed)
    throw new Error("Nabídka se mezitím změnila. Zkontrolujte ji znovu.");
  return { quote, mail, approvedAt: sealed.approvedAt };
}

/**
 * Records that the current version left for the customer. An e-mailed offer also answers
 * the inquiry, unless the person already replied to it.
 */
export function recordOffer(
  source: DemoState,
  quoteId: string,
  sent: {
    version: number;
    at: string;
    via: "mail" | "manual";
    to?: string;
    body?: string;
    file?: { name: string; size: number };
  },
  workspaceName: string,
): DemoState {
  const { quote, mail } = sendableOffer(source, quoteId, sent.version);
  if (offerSent(quote)) return source;
  const content = offerContent(source, quoteId, workspaceName);
  const time = new Date(sent.at).toLocaleString("cs-CZ", {
    timeZone: "Europe/Prague",
  });
  const version = sent.version > 1 ? ` (revize ${sent.version})` : "";
  const state: DemoState = {
    ...source,
    quotes: source.quotes.map((item) =>
      item.id === quoteId
        ? {
            ...item,
            offers: [
              ...(item.offers ?? []),
              {
                version: sent.version,
                at: sent.at,
                via: sent.via,
                ...(sent.to ? { to: sent.to } : {}),
                ...(sent.body ? { body: sent.body } : {}),
                ...(sent.file ? { file: sent.file.name } : {}),
                validUntil: content.validUntil,
                supplier: {
                  ...content.supplier,
                  offerNote: content.note,
                  // Only the reference: the picture would grow with every offer.
                  ...(source.companyProfile?.logoId
                    ? { logoId: source.companyProfile.logoId }
                    : {}),
                },
              },
            ],
            events: [
              ...(item.events ?? []),
              {
                text:
                  sent.via === "mail"
                    ? `Nabídka${version} odeslána na ${sent.to}`
                    : `Nabídka${version} předána zákazníkovi mimo aplikaci`,
                date: time,
              },
            ],
          }
        : item,
    ),
  };
  // Nobody wrote the inquiry by e-mail: the offer opens a conversation in its mailbox.
  if (isWrittenInquiry(mail)) {
    const envelope = sent.via === "mail" ? replyEnvelope(state, mail.id) : null;
    return envelope
      ? {
          ...state,
          mails: state.mails.map((item) =>
            item.id === mail.id
              ? {
                  ...item,
                  mailboxId: envelope.mailboxId,
                  recipientAddress: envelope.from,
                }
              : item,
          ),
        }
      : state;
  }
  return sent.via === "mail" && !isAnswered(mail)
    ? markReplySent(
        state,
        mail.id,
        sent.body ?? "",
        sent.at,
        sent.file ? [sent.file] : [],
      )
    : state;
}

/** The offer waits for an answer and this is its next reminder; throws otherwise. */
export function remindableOffer(quote: DemoQuote, reminder: number) {
  const sent = offerSent(quote);
  if (
    !sent ||
    quote.state !== "Nabídka odeslána" ||
    reminder !== (sent.reminders?.length ?? 0) + 1
  )
    throw new Error("Nabídka se mezitím změnila. Zkontrolujte ji znovu.");
  return sent;
}

/** Records a reminder of the current offer; without a recipient it happened outside the app. */
export function recordReminder(
  source: DemoState,
  quoteId: string,
  sent: {
    version: number;
    reminder: number;
    at: string;
    to?: string;
    body?: string;
  },
): DemoState {
  const { quote } = sendableOffer(source, quoteId, sent.version);
  const offer = remindableOffer(quote, sent.reminder);
  return {
    ...source,
    quotes: source.quotes.map((item) =>
      item.id === quoteId
        ? {
            ...item,
            offers: item.offers!.map((entry) =>
              entry.version === offer.version && entry.at === offer.at
                ? {
                    ...entry,
                    reminders: [
                      ...(entry.reminders ?? []),
                      {
                        at: sent.at,
                        ...(sent.to ? { to: sent.to } : {}),
                        ...(sent.body ? { body: sent.body } : {}),
                      },
                    ],
                  }
                : entry,
            ),
            events: [
              ...(item.events ?? []),
              {
                text: sent.to
                  ? `Připomínka nabídky odeslána na ${sent.to}`
                  : "Nabídka připomenuta mimo aplikaci",
                date: new Date(sent.at).toLocaleString("cs-CZ", {
                  timeZone: "Europe/Prague",
                }),
              },
            ],
          }
        : item,
    ),
  };
}

/** Offers and reminders e-mailed in the conversations of `mails`, except the reply itself. */
export function sentOffers(state: DemoState, mails: DemoState["mails"]) {
  return state.quotes.flatMap((quote) => {
    const mail = mails.find((item) => item.id === quote.mailId);
    if (!mail) return [];
    return (quote.offers ?? []).flatMap((offer) => [
      ...(offer.via === "mail" && offer.at !== replySentAt(mail)
        ? [
            {
              id: `${quote.id}-${offer.version}`,
              title: `Nabídka ${quote.id}`,
              at: offer.at,
              body: offer.body ?? "",
              file: offer.file ?? null,
            },
          ]
        : []),
      ...(offer.reminders ?? []).flatMap((reminder, index) =>
        reminder.to
          ? [
              {
                id: `${quote.id}-${offer.version}-reminder-${index + 1}`,
                title: `Připomínka nabídky ${quote.id}`,
                at: reminder.at,
                body: reminder.body ?? "",
                file: offerFileName({
                  number: quote.id,
                  version: offer.version,
                  mark: "",
                }),
              },
            ]
          : [],
      ),
    ]);
  });
}
export type SentOffer = ReturnType<typeof sentOffers>[number];

/** A made-up offer that shows how the company's details look on paper. */
export function sampleOffer(profile: CompanyProfile, logo = ""): OfferContent {
  const issued = pragueDate();
  const lines = [
    { product: "Terasové prkno modřín", unit: "m²", qty: 22, price: 890 },
    { product: "Montážní vruty (balení)", unit: "bal", qty: 2, price: 350 },
  ];
  const { offerDays, offerNote, vatPayer, ...supplier } = profile;
  const taxRate = vatPayer ? undefined : "0";
  const totals = caseTotals({
    lines: lines.map((line) => ({ ...line, cost: 0 })),
    taxRate,
  });
  return {
    mark: SAMPLE_MARK,
    number: "N-0000",
    version: 1,
    issued,
    validUntil: shiftDate(issued, offerDays),
    supplier,
    customer: { name: "Jan Vzor", email: "jan.vzor@example.cz" },
    subject: "Terasa u rodinného domu",
    place: "Brno",
    lines: lines.map((line, index) => ({
      name: line.product,
      quantity: line.qty,
      unit: line.unit,
      price: String(line.price),
      net: totals.lineNet[index],
    })),
    discount: null,
    net: totals.net,
    vat: totals.vat,
    vatRate: vatRate({ taxRate }),
    gross: totals.gross,
    note: offerNote,
    logo,
  };
}
