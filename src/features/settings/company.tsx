"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import {
  companyProfile,
  saveCompanyProfile,
  type CompanyForm,
} from "@/domain/company";
import { logoData } from "@/domain/logo";
import { sampleOffer } from "@/domain/offer";
import { downloadOffer } from "@/features/cases/offer-file";
import { CompanyLogo } from "./company-logo";

const fields = [
  ["name", "Název firmy", 200, "text", "organization"],
  ["address", "Adresa sídla", 300, "text", "street-address"],
  ["ico", "IČO", 20, "text", "off"],
  ["dic", "DIČ", 20, "text", "off"],
  ["phone", "Telefon", 40, "tel", "tel"],
  ["email", "E-mail", 320, "email", "email"],
  ["web", "Web", 200, "text", "url"],
  ["offerDays", "Platnost nabídky (dní)", 3, "text", "off"],
] as const;

/** Details of the company printed on offers. Nothing is sent from here. */
export function CompanySettings() {
  const repository = useDemoRepository();
  const [draft, setDraft] = useState<CompanyForm | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const profile = companyProfile(
    repository.state.companyProfile,
    repository.workspaceName,
  );
  const form = draft ?? { ...profile, offerDays: String(profile.offerDays) };
  useEffect(() => {
    if (!draft) return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [draft]);
  const change = (field: keyof CompanyForm, value: string | boolean) => {
    setDraft({ ...form, [field]: value });
    setError("");
    setNotice("");
  };
  const save = async () => {
    setPending(true);
    const result = await repository.update((state) =>
      saveCompanyProfile(state, form),
    );
    setPending(false);
    setError(result.error ?? "");
    if (result.error) return;
    setDraft(null);
    setNotice("Údaje firmy jsou uložené.");
  };
  return (
    <section className="settings-workspace" aria-label="Údaje firmy">
      <div className="settings-section-heading">
        <div>
          <h2>Údaje na nabídkách</h2>
          <p className="settings-muted">
            Tisknou se na každou nabídku, kterou pošlete zákazníkovi.
          </p>
        </div>
        <Link className="button" href="/settings">
          Zpět do nastavení
        </Link>
      </div>
      <Card>
        <CompanyLogo />
        <form
          className="purchase-form company-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={pending || repository.readOnly}>
            {fields.map(([field, label, max, type, autoComplete]) => (
              <label key={field}>
                {label}
                <input
                  type={type}
                  required={field === "name"}
                  maxLength={max}
                  inputMode={
                    field === "ico" || field === "offerDays"
                      ? "numeric"
                      : undefined
                  }
                  autoComplete={autoComplete}
                  value={form[field]}
                  onChange={(event) => change(field, event.target.value)}
                />
              </label>
            ))}
            <label className="mail-settings-option company-vat">
              <input
                type="checkbox"
                role="switch"
                className="mail-switch-input"
                checked={form.vatPayer}
                onChange={(event) => change("vatPayer", event.target.checked)}
              />
              <span className="mail-switch" aria-hidden="true" />
              <span>
                Jsme plátci DPH
                <small>
                  {form.vatPayer
                    ? "Sazbu 21 nebo 12 % vyberete v kalkulaci."
                    : "Nabídky budou bez DPH a s poznámkou, že nejste plátce."}
                </small>
              </span>
            </label>
            <label className="company-note">
              Text pod cenami
              <textarea
                rows={4}
                maxLength={2000}
                placeholder="Například: Dodací lhůta 3 týdny od potvrzení. Splatnost faktury 14 dní."
                value={form.offerNote}
                onChange={(event) => change("offerNote", event.target.value)}
              />
            </label>
            <div className="purchase-form-action company-actions">
              <Button
                primary
                type="submit"
                disabled={
                  !draft || !form.name.trim() || !!repository.error || pending
                }
              >
                {pending ? "Ukládám…" : "Uložit údaje"}
              </Button>
              <Button
                onClick={() =>
                  void downloadOffer(
                    sampleOffer(
                      {
                        ...form,
                        offerDays: Number(form.offerDays) || profile.offerDays,
                      },
                      logoData(
                        repository.state,
                        repository.state.companyProfile?.logoId,
                      ),
                    ),
                  ).catch(() =>
                    setError("Vzor se nepodařilo připravit. Zkuste to znovu."),
                  )
                }
              >
                Vzorová nabídka v PDF
              </Button>
              {draft && (
                <Button
                  onClick={() => {
                    setDraft(null);
                    setError("");
                  }}
                >
                  Zahodit změny
                </Button>
              )}
            </div>
          </fieldset>
        </form>
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        <p className="settings-notice" role="status">
          {notice}
        </p>
      </Card>
    </section>
  );
}
