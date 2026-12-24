"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AddressInput } from "@/components/address-input";
import { Button, Card } from "@/components/ui";
import { useDraftWarning } from "@/components/use-draft-warning";
import { caseHref } from "@/demo/case-adapter";
import { useDemoRepository, useOwnCompany } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { customers, findCustomer, type Customer } from "@/domain/customers";
import { telHref } from "@/domain/driver-sheet";
import { inboxHref } from "@/domain/inbox";
import {
  createInquiry,
  editInquiry,
  inquiryChannels,
  inquiryContact,
  type InquiryContact,
  type InquiryForm,
} from "@/domain/inquiries";
import { connectedMailboxes } from "@/domain/mail-sync";
import { mailThread } from "@/domain/mail-thread";
import { sentOffers } from "@/domain/offer";
import { ThreadEntries, threadTimeline } from "@/features/mail/thread";
import type { CaseViewProps } from "./types";

/** Contact and note, the same fields for a new inquiry and for its later corrections. */
function ContactFields({
  value,
  state,
  disabled,
  onChange,
}: {
  value: InquiryContact;
  state: DemoState;
  disabled: boolean;
  onChange(change: Partial<InquiryContact>): void;
}) {
  const own = useOwnCompany();
  const boxes = own ? connectedMailboxes(state) : [];
  return (
    <>
      <label>
        Telefon
        <input
          type="tel"
          autoComplete="off"
          maxLength={40}
          value={value.phone}
          disabled={disabled}
          onChange={(event) => onChange({ phone: event.target.value })}
        />
      </label>
      <label>
        E-mail
        <input
          type="email"
          autoComplete="off"
          maxLength={320}
          value={value.email}
          disabled={disabled}
          onChange={(event) => onChange({ email: event.target.value })}
        />
        {own && <small>Potřebujete ho, když má nabídka odejít e-mailem.</small>}
      </label>
      {boxes.length > 1 && (
        <label>
          Nabídku poslat ze schránky
          <select
            value={value.mailboxId || boxes[0].id}
            disabled={disabled}
            onChange={(event) => onChange({ mailboxId: event.target.value })}
          >
            {boxes.map((box) => (
              <option key={box.id} value={box.id}>
                {box.address}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="inquiry-wide">
        Poznámka
        <textarea
          rows={5}
          maxLength={10000}
          placeholder="Co zákazník řekl: rozměry, množství, termín…"
          value={value.note}
          disabled={disabled}
          onChange={(event) => onChange({ note: event.target.value })}
        />
      </label>
    </>
  );
}

/** An inquiry that did not come by e-mail; saving it opens its calculation. */
export function NewInquiry() {
  const { ready, state } = useDemoRepository();
  const params = useSearchParams();
  if (!ready) return <Card role="status">Načítání…</Card>;
  const list = customers(state);
  return (
    <InquiryFormCard
      list={list}
      known={findCustomer(list, params.get("customer") ?? "")}
    />
  );
}
function InquiryFormCard({
  list,
  known,
}: {
  list: Customer[];
  known: Customer | null;
}) {
  const repository = useDemoRepository(),
    own = useOwnCompany(),
    router = useRouter();
  const [form, setForm] = useState<InquiryForm>({
    channel: "Telefon",
    customer: known?.name ?? "",
    phone: known?.phone ?? "",
    email: known?.email ?? "",
    place: known?.place ?? "",
    subject: "",
    note: "",
    mailboxId: "",
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  // One id per form: a repeated save after a lost answer finds the first record.
  const id = useRef<string>(undefined);
  useDraftWarning(!busy && !!(form.subject || form.note));
  const change = (next: Partial<InquiryForm>) =>
    setForm((current) => ({ ...current, ...next }));
  const pickCustomer = (customer: string) => {
    const [found, another] = list.filter(({ name }) => name === customer);
    change(
      found && !another
        ? {
            customer,
            phone: form.phone || found.phone,
            email: form.email || (found.email ?? ""),
            place: form.place || found.place,
          }
        : { customer },
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    let quoteId = "";
    const result = await repository.update((state) => {
      const created = createInquiry(state, form, {
        id: (id.current ??= crypto.randomUUID()),
        sample: !own,
      });
      quoteId = created.quoteId;
      return created.state;
    });
    setBusy(false);
    if (result.error) return setError(result.error);
    router.push(caseHref(quoteId, "calculation"));
  };
  const disabled = busy || repository.readOnly || !!repository.error;
  return (
    <section className="case-workspace" aria-label="Nová poptávka">
      <Card className="inquiry-card">
        <p className="case-muted">
          Zapište, kdo volal nebo přišel a co chce. Pak rovnou spočítáte cenu a
          připravíte nabídku.
        </p>
        <form className="inquiry-form" noValidate onSubmit={submit}>
          <fieldset className="inquiry-channel inquiry-wide">
            <legend>Jak se ozval</legend>
            {inquiryChannels.map((channel) => (
              <label key={channel}>
                <input
                  type="radio"
                  name="channel"
                  checked={form.channel === channel}
                  disabled={disabled}
                  onChange={() => change({ channel })}
                />
                {channel}
              </label>
            ))}
          </fieldset>
          <label>
            Zákazník
            <input
              required
              autoComplete="off"
              list="known-customers"
              maxLength={200}
              value={form.customer}
              disabled={disabled}
              onChange={(event) => pickCustomer(event.target.value)}
            />
          </label>
          <datalist id="known-customers">
            {[...new Set(list.map(({ name }) => name))].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <label>
            Co poptává
            <input
              required
              autoComplete="off"
              maxLength={200}
              placeholder="Třeba pergola 4 × 3 m"
              value={form.subject}
              disabled={disabled}
              onChange={(event) => change({ subject: event.target.value })}
            />
          </label>
          <label className="inquiry-wide">
            Místo dodání
            <AddressInput
              maxLength={300}
              value={form.place}
              disabled={disabled}
              onValueChange={(place) => change({ place })}
            />
          </label>
          <ContactFields
            value={form}
            state={repository.state}
            disabled={disabled}
            onChange={change}
          />
          {error && (
            <p className="case-error inquiry-wide" role="alert">
              {error}
            </p>
          )}
          <div className="case-actions inquiry-wide">
            <Button
              primary
              type="submit"
              disabled={
                disabled || !form.customer.trim() || !form.subject.trim()
              }
            >
              {busy ? "Ukládám…" : "Uložit a spočítat cenu"}
            </Button>
            <Link className="button" href="/cases">
              Zrušit
            </Link>
          </div>
        </form>
      </Card>
    </section>
  );
}

/** What a person wrote down about the inquiry, and what has been sent since. */
export function WrittenInquiry({ mail, state, report }: CaseViewProps) {
  const repository = useDemoRepository(),
    router = useRouter();
  const saved = inquiryContact(mail);
  const [draft, setDraft] = useState<InquiryContact | null>(null),
    [busy, setBusy] = useState(false);
  useDraftWarning(!!draft);
  const phone = telHref(saved.phone);
  const thread = mailThread(state, mail.id!);
  const { before, after } = threadTimeline(
    thread,
    mail.id!,
    sentOffers(state, thread),
  );
  const received = Date.parse(
    String((mail as { receivedAt?: unknown }).receivedAt),
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    const result = await repository.update((current) =>
      editInquiry(current, mail.id!, draft),
    );
    setBusy(false);
    report(
      result.error ? { error: result.error } : { notice: "Poptávka uložena." },
    );
    if (!result.error) setDraft(null);
  };
  return (
    <>
      <Card>
        <div className="case-card-heading">
          <div>
            <div className="eyebrow">POPTÁVKA BEZ E-MAILU</div>
            <h3>{mail.subject}</h3>
            <small>
              {mail.provider}
              {received &&
                ` · ${new Date(received).toLocaleString("cs-CZ", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Europe/Prague",
                })}`}
            </small>
          </div>
          {(phone || saved.email) && (
            <div className="case-actions">
              {phone && (
                <a className="button" href={phone}>
                  Zavolat
                </a>
              )}
              {saved.email && (
                <a className="button" href={`mailto:${saved.email}`}>
                  Napsat e-mail
                </a>
              )}
            </div>
          )}
        </div>
        <form className="inquiry-form" noValidate onSubmit={save}>
          <ContactFields
            value={draft ?? saved}
            state={state}
            disabled={busy || repository.readOnly || !!repository.error}
            onChange={(change) =>
              setDraft((current) => ({ ...(current ?? saved), ...change }))
            }
          />
          {draft && (
            <div className="case-actions inquiry-wide">
              <Button primary type="submit" disabled={busy}>
                Uložit změny
              </Button>
              <Button disabled={busy} onClick={() => setDraft(null)}>
                Zahodit
              </Button>
            </div>
          )}
        </form>
      </Card>
      {before.length + after.length > 0 && (
        <Card>
          <h3>E-maily se zákazníkem</h3>
          <ThreadEntries
            entries={[...before, ...after]}
            onOpen={(id) => router.push(inboxHref(id))}
          />
        </Card>
      )}
    </>
  );
}
