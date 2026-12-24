"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { missingCompanyDetails } from "@/domain/company";
import { replyEnvelope } from "@/domain/mail-sync";
import {
  offerContent,
  offerFingerprint,
  offerMessage,
  reminderMessage,
  type OfferContent,
} from "@/domain/offer";
import { fileSize } from "@/features/mail/attachments";
import { offerFile } from "./offer-file";

type Review = {
  content: OfferContent;
  /** Binds the confirmation to the document the person could open here. */
  fingerprint: string;
  file: File;
  url: string;
};

/**
 * Sends the approved offer, or a reminder of the one that left, from the company's mailbox.
 * The person checks the recipient, the text and the document and confirms; the server builds
 * the same document again and refuses to send anything else.
 */
export function OfferSend({
  quoteId,
  mailId,
  disabled,
  primary = true,
  reminder,
  onSent,
}: {
  quoteId: string;
  mailId: string;
  disabled: boolean;
  primary?: boolean;
  /** Asks about the offer sent at `sentAt`; `order` counts its reminders from 1. */
  reminder?: { order: number; sentAt: string };
  onSent(to: string): void;
}) {
  const id = reminder ? "offer-reminder" : "offer-send";
  const repository = useDemoRepository();
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<Review | null>(null),
    [body, setBody] = useState(""),
    [checked, setChecked] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false);
  const envelope = replyEnvelope(repository.state, mailId);
  const url = review?.url;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  if (!envelope) return null;
  const missing = missingCompanyDetails(repository.state);
  const open = async () => {
    setPending(true);
    setError("");
    try {
      const content = offerContent(
        repository.state,
        quoteId,
        repository.workspaceName ?? "",
      );
      const file = await offerFile(content);
      setReview({
        content,
        fingerprint: await offerFingerprint(content),
        file,
        url: URL.createObjectURL(file),
      });
      // Text the person already edited stays, also after a failed attempt.
      setBody(
        (current) =>
          current ||
          (reminder
            ? reminderMessage(content, reminder.sentAt)
            : offerMessage(content)),
      );
      setChecked(false);
      dialog.current?.showModal();
    } catch {
      setError("Nabídku se nepodařilo připravit. Zkuste to znovu.");
    } finally {
      setPending(false);
    }
  };
  const version = review?.content.version ?? 1;
  const finish = (result: { error: string | null }) => {
    setPending(false);
    if (result.error) {
      setError(result.error);
      setChecked(false);
      setUncertain(/potvrzený výsledek|Nevíme jistě/.test(result.error));
      return;
    }
    dialog.current?.close();
    onSent(envelope.to);
  };
  const send = async () => {
    if (!review) return;
    setPending(true);
    setError("");
    finish(
      await repository.executeMail({
        kind: "mail-offer",
        quoteId,
        version,
        to: envelope.to,
        subject: envelope.subject,
        body: body.trim(),
        content: review.fingerprint,
        ...(reminder ? { reminder: reminder.order } : {}),
      }),
    );
  };
  const resolve = async (outcome: "sent" | "failed") => {
    setPending(true);
    setError("");
    const result = await repository.executeMail({
      kind: "mail-offer-resolve",
      quoteId,
      version,
      ...(reminder ? { reminder: reminder.order } : {}),
      outcome,
    });
    if (outcome === "sent" || result.error) return finish(result);
    setPending(false);
    setUncertain(false);
  };
  return (
    <>
      <Button
        primary={primary}
        disabled={disabled || pending}
        data-action={reminder ? "offerRemind" : "offerSend"}
        onClick={() => void open()}
      >
        {pending && !review
          ? "Připravuji nabídku…"
          : reminder
            ? "Připomenout e-mailem…"
            : "Odeslat zákazníkovi…"}
      </Button>
      {!review && error && (
        <p className="case-error" role="alert">
          {error}
        </p>
      )}
      <dialog
        ref={dialog}
        className="mail-send-dialog offer-send-dialog"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <h2 id={`${id}-title`}>
          {reminder ? "Připomenout nabídku" : "Odeslat nabídku zákazníkovi"}
        </h2>
        <dl>
          <dt>Od</dt>
          <dd>{envelope.from}</dd>
          <dt>Komu</dt>
          <dd>{envelope.to}</dd>
          <dt>Předmět</dt>
          <dd>{envelope.subject}</dd>
          <dt>Příloha</dt>
          <dd>
            {review && (
              <a href={review.url} target="_blank" rel="noreferrer">
                {review.file.name} ({fileSize(review.file.size)}) – otevřít
              </a>
            )}
          </dd>
        </dl>
        <label className="offer-send-text" htmlFor={`${id}-body`}>
          Text e-mailu
        </label>
        <textarea
          id={`${id}-body`}
          rows={11}
          maxLength={10000}
          value={body}
          readOnly={pending}
          onChange={(event) => {
            setBody(event.target.value);
            // Another text needs another look.
            setChecked(false);
          }}
        />
        {missing.length > 0 && (
          <p className="offer-missing">
            Na nabídce chybí {missing.join(", ")}. Doplníte to v Nastavení →
            Údaje firmy.
          </p>
        )}
        <label>
          <input
            type="checkbox"
            checked={checked}
            disabled={pending}
            onChange={(event) => setChecked(event.target.checked)}
          />{" "}
          Zkontroloval(a) jsem adresáta, text i nabídku a chci e-mail odeslat.
        </label>
        {error && (
          <p className="inbox-feedback error" role="alert">
            {error}
          </p>
        )}
        {uncertain && (
          <div className="mail-send-uncertain">
            <p>
              Podívejte se do složky Odeslané ve své schránce, jestli tam e-mail
              je.
            </p>
            {repository.role === "owner" ? (
              <>
                <Button disabled={pending} onClick={() => void resolve("sent")}>
                  Ano, odešel
                </Button>
                <Button
                  disabled={pending}
                  onClick={() => void resolve("failed")}
                >
                  Ne, neodešel
                </Button>
              </>
            ) : (
              <p>Výsledek potvrdí vlastník firmy.</p>
            )}
          </div>
        )}
        <div className="actions">
          <Button disabled={pending} onClick={() => dialog.current?.close()}>
            Zrušit
          </Button>
          <Button
            primary
            disabled={!checked || pending || uncertain || !body.trim()}
            onClick={() => void send()}
          >
            {pending ? "Odesílám…" : "Odeslat"}
          </Button>
        </div>
      </dialog>
    </>
  );
}
