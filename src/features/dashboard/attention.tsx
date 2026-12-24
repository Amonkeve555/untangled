"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { setConversationHandled } from "@/domain/conversations";
import { counted } from "@/domain/czech";
import {
  DASHBOARD_LIST_LIMIT,
  INQUIRY_WAITING_DAYS,
  attentionMails,
} from "@/domain/dashboard";
import { inboxHref } from "@/domain/inbox";
import { priorityLabels } from "@/domain/mail-flags";
import { dayCount } from "@/domain/next-step";

/** Conversations waiting for someone; one click settles those that need no reply. */
export function AttentionCard({ state }: { state: DemoState }) {
  const repository = useDemoRepository();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [settled, setSettled] = useState<{ id: string; subject: string } | null>(
      null,
    );
  const undo = useRef<HTMLButtonElement>(null);
  // The row with the pressed button is gone, so the keyboard continues at the way back.
  useEffect(() => {
    if (settled) undo.current?.focus({ preventScroll: true });
  }, [settled]);
  const mails = attentionMails(state);
  const moreMails = mails.length - DASHBOARD_LIST_LIMIT;
  const settle = async (id: string, subject: string, handled: boolean) => {
    setBusy(true);
    const result = await repository.update((current) =>
      setConversationHandled(current, id, handled),
    );
    setBusy(false);
    setError(result.error ?? "");
    if (!result.error) setSettled(handled ? { id, subject } : null);
  };
  return (
    <Card className="attention-card">
      <div className="section-heading">
        <div>
          <div className="eyebrow attention-eyebrow">
            <span />
            E-MAILY K VYŘÍZENÍ
          </div>
          <h2 className="card-heading">Vyžaduje pozornost</h2>
          <p>Nejnaléhavější zprávy jsou nahoře.</p>
        </div>
        <span
          className="attention-count"
          aria-label={counted(
            mails.length,
            "nevyřízená konverzace",
            "nevyřízené konverzace",
            "nevyřízených konverzací",
          )}
        >
          {mails.length}
        </span>
      </div>
      <div className="attention-list">
        {mails.slice(0, DASHBOARD_LIST_LIMIT).map((mail) => (
          <div className="attention-item" key={mail.id}>
            <Link className="attention-row" href={mail.href}>
              <span className="sender-avatar" aria-hidden="true">
                {mail.initials}
              </span>
              <span className="attention-content">
                <strong>
                  {mail.unread && (
                    <span className="attention-unread">
                      <span className="sr-only">Nepřečteno: </span>
                    </span>
                  )}
                  {mail.subject}
                </strong>
                <small>
                  {mail.sender} <span aria-hidden="true">·</span>{" "}
                  {mail.provider}
                </small>
                {(mail.priority ||
                  mail.inquiry ||
                  !!mail.days ||
                  mail.count > 1 ||
                  mail.quoteId) && (
                  <span className="attention-tags">
                    {mail.priority && (
                      <span className={`dash-tag ${mail.priority}`}>
                        {priorityLabels[mail.priority]} priorita
                      </span>
                    )}
                    {mail.inquiry && <span className="dash-tag">Poptávka</span>}
                    {!!mail.days && (
                      <span
                        className={`dash-tag ${mail.inquiry && mail.days >= INQUIRY_WAITING_DAYS ? "todo" : ""}`}
                      >
                        Čeká {dayCount(mail.days)}
                      </span>
                    )}
                    {mail.count > 1 && (
                      <span className="dash-tag">
                        {counted(mail.count, "zpráva", "zprávy", "zpráv")}
                      </span>
                    )}
                    {mail.quoteId && (
                      <span className="dash-tag">Kalkulace {mail.quoteId}</span>
                    )}
                  </span>
                )}
              </span>
            </Link>
            {!repository.readOnly && (
              <Button
                className="attention-done"
                disabled={busy || !!repository.error}
                aria-label={`Vyřízeno: ${mail.subject}`}
                title="Vyřízeno bez odpovědi"
                onClick={() => void settle(mail.id, mail.subject, true)}
              >
                <span aria-hidden="true">✓</span> <span>Vyřízeno</span>
              </Button>
            )}
          </div>
        ))}
      </div>
      <div className="attention-undo" aria-live="polite">
        {settled && (
          <>
            <span>„{settled.subject}“ je vyřízeno.</span>
            <Button
              ref={undo}
              className="quiet-button"
              disabled={busy}
              onClick={() => void settle(settled.id, settled.subject, false)}
            >
              Vrátit zpět
            </Button>
          </>
        )}
      </div>
      {error && (
        <p className="case-error" role="alert">
          {error}
        </p>
      )}
      {mails.length ? (
        <div className="attention-footer">
          <Link
            className="button primary attention-primary"
            href={mails[0].href}
          >
            {mails[0].inquiry || mails[0].sample
              ? "Vyřídit první poptávku"
              : "Otevřít první zprávu"}{" "}
            <span aria-hidden="true">→</span>
          </Link>
          {moreMails > 0 && (
            <Link className="attention-more" href={inboxHref()}>
              {counted(
                moreMails,
                "další konverzace",
                "další konverzace",
                "dalších konverzací",
              )}{" "}
              v e-mailech <span aria-hidden="true">↗</span>
            </Link>
          )}
        </div>
      ) : (
        <div className="attention-empty">
          <span aria-hidden="true">✓</span>
          <p>Všechny e-maily jsou vyřízeny.</p>
        </div>
      )}
    </Card>
  );
}
