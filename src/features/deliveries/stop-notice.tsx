"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import type { DeliveryCommand } from "@/domain/deliveries";
import { normalizeTime, type DeliveryRun } from "@/domain/delivery-runs";
import { deliveryNotice, mailtoHref } from "@/domain/delivery-notice";
import { NoticeSend } from "./notice-send";

/** Agreed time window for one stop; saved on blur or Enter like the load field. */
export function WindowInput({
  run,
  stopId,
  blocked,
  conflict,
  onRun,
}: {
  run: DeliveryRun;
  stopId: string;
  blocked: boolean;
  conflict: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const saved = run.windows?.[stopId];
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const value = draft ?? {
    from: saved?.from.replace(/^0(\d)/, "$1") ?? "",
    to: saved?.to.replace(/^0(\d)/, "$1") ?? "",
  };
  const commit = async (next = value) => {
    if (!draft) return;
    const from = normalizeTime(next.from),
      to = normalizeTime(next.to);
    if (from === (saved?.from ?? "") && to === (saved?.to ?? "")) {
      setDraft(null);
      return;
    }
    // Wait until both ends are filled (or both cleared) before saving.
    if (!!from !== !!to) return;
    if (await onRun({ kind: "run-window", runId: run.id, stopId, from, to }))
      setDraft(null);
  };
  const field = (key: "from" | "to", label: string) => (
    <input
      aria-label={label}
      inputMode="numeric"
      maxLength={5}
      placeholder={key === "from" ? "od" : "do"}
      value={value[key]}
      disabled={blocked && draft === null}
      onChange={(event) => setDraft({ ...value, [key]: event.target.value })}
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void commit();
        }
        if (event.key === "Escape") setDraft(null);
      }}
    />
  );
  return (
    <span
      className={`delivery-load-input delivery-window-input${conflict ? " is-conflict" : ""}`}
    >
      <span>Čas</span>
      {field("from", "Čas doručení od")}
      <span aria-hidden="true">–</span>
      {field("to", "Čas doručení do")}
      {conflict && (
        <span className="delivery-window-warning">nesedí s pořadím</span>
      )}
    </span>
  );
}

/** Prepared notice for the customer; the person edits it and sends it from their own mail. */
export function StopNotice({
  run,
  stopId,
  blocked,
  onRun,
}: {
  run: DeliveryRun;
  stopId: string;
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const repository = useDemoRepository();
  const [open, setOpen] = useState(false),
    [body, setBody] = useState(""),
    [copied, setCopied] = useState(false),
    [reviewing, setReviewing] = useState(false);
  const notice = deliveryNotice(
    repository.state,
    run.id,
    stopId,
    repository.workspaceName ?? "Dřevo Smutný",
  );
  if (!notice) return null;
  const notifiedAt = notice.notifiedAt
    ? new Date(notice.notifiedAt).toLocaleString("cs-CZ", {
        timeZone: "Europe/Prague",
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  if (!open)
    return (
      <div className="delivery-notice-line">
        {notifiedAt ? (
          <span className="delivery-notice-done">Avizováno {notifiedAt}</span>
        ) : null}
        <Button
          onClick={() => {
            setBody(notice.body);
            setCopied(false);
            setOpen(true);
          }}
        >
          {notifiedAt ? "Avízo znovu" : "Avízo zákazníkovi"}
        </Button>
      </div>
    );
  return (
    <div className="delivery-proof-form delivery-notice-form">
      <strong>Avízo zákazníkovi</strong>
      <p className="delivery-muted">
        {notice.to
          ? `Pro: ${notice.to}`
          : "E-mail zákazníka neznáme. Text zkopírujte nebo ho pošlete SMS."}
        {" · "}Předmět: {notice.subject}
      </p>
      <label>
        Text avíza
        <textarea
          rows={9}
          maxLength={2000}
          value={body}
          readOnly={reviewing}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <p className="delivery-muted">
        Aplikace nic neodešle bez vaší kontroly. Text pošlete ze svého e-mailu,
        nebo po kontrole přímo z aplikace.
      </p>
      <NoticeSend
        runId={run.id}
        stopId={stopId}
        to={notice.to}
        subject={notice.subject}
        body={body}
        onReviewing={setReviewing}
        onSent={() => setOpen(false)}
      />
      <div className="delivery-form-actions">
        <a
          className="button primary"
          href={mailtoHref({ to: notice.to, subject: notice.subject, body })}
        >
          Otevřít v e-mailu
        </a>
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(body);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Zkopírováno" : "Zkopírovat text"}
        </Button>
        <Button
          disabled={blocked}
          onClick={async () => {
            if (
              await onRun({
                kind: "run-notified",
                runId: run.id,
                stopId,
                notified: true,
              })
            )
              setOpen(false);
          }}
        >
          Označit jako avizované
        </Button>
        {notifiedAt && (
          <Button
            disabled={blocked}
            onClick={() =>
              void onRun({
                kind: "run-notified",
                runId: run.id,
                stopId,
                notified: false,
              })
            }
          >
            Zrušit označení
          </Button>
        )}
        <Button onClick={() => setOpen(false)}>Zavřít</Button>
      </div>
    </div>
  );
}
