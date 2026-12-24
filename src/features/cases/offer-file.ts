import { offerFileName, type OfferContent } from "@/domain/offer";

/** The offer as a file. The document writer and its fonts load only when someone needs them. */
export async function offerFile(content: OfferContent) {
  const { offerPdf } = await import("@/domain/offer-pdf");
  return new File([offerPdf(content)], offerFileName(content), {
    type: "application/pdf",
  });
}

export async function downloadOffer(content: OfferContent) {
  const url = URL.createObjectURL(await offerFile(content));
  const link = document.createElement("a");
  link.href = url;
  link.download = offerFileName(content);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
