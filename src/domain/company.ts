import { z } from "zod";
import type { DemoState } from "@/demo/schema";

import { draftTaxRate } from "./totals";

export const DEFAULT_OFFER_DAYS = 30;

/** Check digit of a Czech company number (IČO). */
export function validIco(value: string) {
  if (!/^\d{8}$/.test(value)) return false;
  const sum = [...value.slice(0, 7)].reduce(
    (total, digit, index) => total + Number(digit) * (8 - index),
    0,
  );
  return (11 - (sum % 11)) % 10 === Number(value[7]);
}

/** The company form as typed: everything except the name may stay empty. */
export const companyFormSchema = z
  .object({
    name: z.string().trim().min(1, "Vyplňte název firmy.").max(200),
    address: z.string().trim().max(300),
    ico: z
      .string()
      .transform((value) => value.replace(/\s/g, ""))
      .refine(
        (value) => !value || validIco(value),
        "IČO má 8 číslic a tohle nesedí. Zkontrolujte ho.",
      ),
    dic: z
      .string()
      .transform((value) => value.replace(/\s/g, "").toUpperCase())
      .refine(
        (value) => !value || /^[A-Z]{2}[0-9A-Z]{2,12}$/.test(value),
        "DIČ začíná zkratkou země, například CZ12345678.",
      ),
    phone: z
      .string()
      .trim()
      .max(40)
      .regex(/^(\+?[0-9 ()/-]{3,40})?$/, "Telefon obsahuje nepovolené znaky."),
    email: z
      .string()
      .trim()
      .max(320)
      .refine(
        (value) => !value || z.email().safeParse(value).success,
        "E-mail není ve správném tvaru.",
      ),
    web: z.string().trim().max(200),
    offerDays: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/, "Platnost zadejte jako počet dní.")
      .transform(Number)
      .refine(
        (value) => value >= 1 && value <= 365,
        "Platnost může být 1 až 365 dní.",
      ),
    offerNote: z.string().trim().max(2000),
    vatPayer: z.boolean(),
  })
  .strict();
export type CompanyForm = z.input<typeof companyFormSchema>;

/** Complete details for forms and documents; missing ones are empty strings. */
export function companyProfile(
  stored: DemoState["companyProfile"] = {},
  workspaceName = "",
) {
  return {
    name: stored.name?.trim() || workspaceName.trim(),
    address: stored.address ?? "",
    ico: stored.ico ?? "",
    dic: stored.dic ?? "",
    phone: stored.phone ?? "",
    email: stored.email ?? "",
    web: stored.web ?? "",
    offerDays: stored.offerDays ?? DEFAULT_OFFER_DAYS,
    offerNote: stored.offerNote ?? "",
    vatPayer: stored.vatPayer ?? true,
  };
}
export type CompanyProfile = ReturnType<typeof companyProfile>;

/** What a business document should carry and is still missing, in words. */
export const missingCompanyDetails = (state: DemoState) =>
  (
    [
      ["name", "název"],
      ["address", "adresa"],
      ["ico", "IČO"],
    ] as const
  )
    .filter(([key]) => !state.companyProfile?.[key]?.trim())
    .map(([, label]) => label);

export function saveCompanyProfile(
  state: DemoState,
  form: CompanyForm,
): DemoState {
  const parsed = companyFormSchema.safeParse(form);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  // Fields added by a newer version stay.
  const next = {
    ...state,
    companyProfile: { ...state.companyProfile, ...parsed.data },
  };
  // Drafts follow the company; approved prices stay as the customer got them.
  return {
    ...next,
    quotes: state.quotes.map((quote) => {
      const taxRate = draftTaxRate(next, quote.taxRate);
      if (quote.state !== "Koncept" || taxRate === quote.taxRate) return quote;
      const draft = { ...quote, taxRate };
      if (!taxRate) delete draft.taxRate;
      return draft;
    }),
  };
}
