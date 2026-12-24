import type { DemoState } from "@/demo/schema";

/**
 * The company's logo for offers. The browser turns any picture into a small JPEG on white,
 * because the picture travels with the company's data and goes into the document as it is.
 * Sent offers keep a reference (`logoId`), so they print with the logo they left with.
 */
export const LOGO_BOX = { width: 600, height: 208 };
export const LOGO_BYTES = 45_000;
/** Replaced logos kept for offers that were sent with them. */
const OLD_LOGOS = 3;

export const base64Bytes = (data: string) =>
  Uint8Array.from(atob(data), (character) => character.charCodeAt(0));

/** Size of a JPEG and whether it has colours, from its frame header; null when it is not one. */
export function jpegInfo(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    const length = bytes[at + 2] * 256 + bytes[at + 3];
    // Baseline, extended and progressive frames; the other C0–CF markers are tables.
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      const height = bytes[at + 5] * 256 + bytes[at + 6],
        width = bytes[at + 7] * 256 + bytes[at + 8],
        channels = bytes[at + 9];
      return width && height && (channels === 1 || channels === 3)
        ? { width, height, gray: channels === 1 }
        : null;
    }
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

export const logoData = (state: DemoState, id: string | undefined) =>
  (id && state.companyLogos?.find((logo) => logo.id === id)?.data) || "";

/** Sets the logo for the next offers, or removes it with null. */
export function setCompanyLogo(
  state: DemoState,
  logo: { id: string; data: string } | null,
): DemoState {
  if (logo) {
    let valid = false;
    try {
      const bytes = base64Bytes(logo.data);
      valid = bytes.length <= LOGO_BYTES && !!jpegInfo(bytes);
    } catch {
      // Not base64 at all.
    }
    if (!valid)
      throw new Error("Logo se nepodařilo uložit. Zkuste jiný obrázek.");
  }
  const used = new Set(
    state.quotes.flatMap((quote) =>
      (quote.offers ?? []).map((offer) => offer.supplier?.logoId),
    ),
  );
  const old = (state.companyLogos ?? [])
    .filter((item) => used.has(item.id) && item.id !== logo?.id)
    .slice(-OLD_LOGOS);
  const profile = { ...state.companyProfile };
  delete profile.logoId;
  const next: DemoState = {
    ...state,
    companyProfile: { ...profile, ...(logo ? { logoId: logo.id } : {}) },
    companyLogos: [...old, ...(logo ? [logo] : [])],
  };
  if (!next.companyLogos!.length) delete next.companyLogos;
  return next;
}
