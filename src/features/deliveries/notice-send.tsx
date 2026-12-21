"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sends the reviewed notice from the company's connected mailbox. The person
 * checks sender, recipient, subject and the exact text and confirms; the
 * server sends exactly that, at most once per route term.
 */
export function NoticeSend({
  runId,
  stopId,
  to: initialTo,
  subject,
  body,
  onSent,
  onReviewing,
}: {
  runId: string;
  stopId: string;
  to: string | null;
  subject: string;
  body: string;
  onSent(): void;
  /** The text is locked while it is being reviewed. */
  onReviewing(reviewing: boolean): void;
}) {
  const repository = useDemoRepository();
  const mailboxes = (repository.state.mailboxes ?? []).filter(
    (box) => box.connection === "connected" && box.address,
  );
  const [to, setTo] = useState(initialTo ?? ""),
    [mailboxId, setMailboxId] = useState(mailboxes[0]?.id ?? ""),
    [review, setReview] = useState(false),
    [checked, setChecked] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false);
  const canSend =
    repository.cloud &&
    (repository.role === "owner" || repository.role === "operator");
  if (!canSend) return null;
  if (!mailboxes.length)
    return (
      <p className="delivery-muted">
        Odeslat přímo z aplikace jde po připojení firemní schránky v Nastavení →
        E-mail.
      </p>
    );
  const box = mailboxes.find((item) => item.id === mailboxId) ?? mailboxes[0];
  const validTo = emailPattern.test(to.trim());
  const leave = () => {
    setReview(false);
    setChecked(false);
    onReviewing(false);
  };
  const send = async () => {
    setPending(true);
    setError("");
    const result = await repository.executeMail({
      kind: "mail-notice",
      runId,
      stopId,
      mailboxId: box.id,
      to: to.trim(),
      subject,
      body,
    });
    setPending(false);
    if (result.error) {
      setError(result.error);
      setUncertain(/potvrzený výsledek/.test(result.error));
      return;
    }
    leave();
    onSent();
  };
  const resolve = async (outcome: "sent" | "failed") => {
    setPending(true);
    const result = await repository.executeMail({
      kind: "mail-notice-resolve",
      runId,
      stopId,
      outcome,
    });
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setUncertain(false);
    setError("");
    if (outcome === "sent") {
      leave();
      onSent();
    }
  };
  if (!review)
    return (
      <div className="delivery-notice-send">
        <label>
          E-mail zákazníka
          <input
            type="email"
            maxLength={320}
            value={to}
            placeholder="zakaznik@example.cz"
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        {mailboxes.length > 1 && (
          <label>
            Odeslat ze schránky
            <select
              value={box.id}
              onChange={(event) => setMailboxId(event.target.value)}
            >
              {mailboxes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.address}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          primary
          disabled={!validTo || !body.trim()}
          onClick={() => {
            setReview(true);
            onReviewing(true);
          }}
        >
          Zkontrolovat a odeslat z aplikace
        </Button>
      </div>
    );
  return (
    <div
      className="delivery-notice-review"
      role="group"
      aria-label="Kontrola avíza"
    >
      <strong>Odeslat skutečný e-mail</strong>
      <dl>
        <dt>Od</dt>
        <dd>{box.address}</dd>
        <dt>Komu</dt>
        <dd>{to.trim()}</dd>
        <dt>Předmět</dt>
        <dd>{subject}</dd>
      </dl>
      <pre className="mail-send-body">{body}</pre>
      <label className="mail-settings-option">
        <input
          type="checkbox"
          role="switch"
          className="mail-switch-input"
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
        />
        <span className="mail-switch" aria-hidden="true" />
        <span>Zkontroloval(a) jsem adresáta i text a chci avízo odeslat.</span>
      </label>
      {error && (
        <p className="delivery-error" role="alert">
          {error}
        </p>
      )}
      <div className="delivery-form-actions">
        <Button
          primary
          disabled={!checked || pending}
          onClick={() => void send()}
        >
          {pending ? "Odesílám…" : "Odeslat avízo"}
        </Button>
        <Button disabled={pending} onClick={leave}>
          Zpět k úpravám
        </Button>
        {uncertain && repository.role === "owner" && (
          <>
            <Button disabled={pending} onClick={() => void resolve("sent")}>
              V Odeslaných je, odešlo
            </Button>
            <Button disabled={pending} onClick={() => void resolve("failed")}>
              Neodešlo
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
