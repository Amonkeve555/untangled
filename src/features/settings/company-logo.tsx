"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { LOGO_BOX, LOGO_BYTES, logoData, setCompanyLogo } from "@/domain/logo";

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
/** Any picture the browser opens → a small JPEG on white, the only kind the document takes. */
async function smallPicture(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || LOGO_BOX.width,
      height = image.naturalHeight || LOGO_BOX.height;
    const fit = Math.min(LOGO_BOX.width / width, LOGO_BOX.height / height);
    // Vector pictures may grow to the full size, others would only get blurred.
    const scale = file.type === "image/svg+xml" ? fit : Math.min(fit, 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.92, 0.8, 0.65, 0.45]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size <= LOGO_BYTES) return await base64(blob);
    }
    throw new Error("too large");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The logo printed on offers; it is saved at once, apart from the form below. */
export function CompanyLogo() {
  const repository = useDemoRepository();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const logo = logoData(
    repository.state,
    repository.state.companyProfile?.logoId,
  );
  const disabled = pending || repository.readOnly || !!repository.error;
  const save = async (file: File | null) => {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const data = file && (await smallPicture(file));
      const result = await repository.update((state) =>
        setCompanyLogo(state, data ? { id: crypto.randomUUID(), data } : null),
      );
      setError(result.error ?? "");
      if (!result.error)
        setNotice(
          data
            ? "Logo je uložené. Vytiskne se na další nabídky."
            : "Logo je odebrané.",
        );
    } catch {
      setError("Obrázek se nepodařilo načíst. Zkuste PNG nebo JPG.");
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="company-logo" role="group" aria-label="Logo na nabídkách">
      <div className="company-logo-preview">
        {logo ? (
          // The picture comes from the company's own data, so the image service has no use.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`data:image/jpeg;base64,${logo}`} alt="Logo firmy" />
        ) : (
          <span>Bez loga</span>
        )}
      </div>
      <div>
        <strong>Logo na nabídkách</strong>
        <p className="settings-muted">
          Tiskne se nahoře na bílém papíře. Hodí se PNG, JPG nebo SVG.
        </p>
        <div className="company-logo-actions">
          <Button disabled={disabled} onClick={() => input.current?.click()}>
            {pending ? "Ukládám…" : logo ? "Vyměnit logo" : "Nahrát logo"}
          </Button>
          {logo && (
            <Button disabled={disabled} onClick={() => void save(null)}>
              Odebrat
            </Button>
          )}
          <input
            ref={input}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            aria-label="Soubor s logem"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // The same file can be chosen again after a failure.
              event.target.value = "";
              if (file) void save(file);
            }}
          />
        </div>
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        <p className="company-logo-notice" role="status">
          {notice}
        </p>
      </div>
    </div>
  );
}
