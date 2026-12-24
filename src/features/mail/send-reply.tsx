"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import {
  MAX_REPLY_BYTES,
  MAX_REPLY_FILES,
  replyEnvelope,
  safeFileName,
} from "@/domain/mail-sync";
import { fileSize } from "./attachments";

const sha256 = async (file: File) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

type SendRecord = { mailId: string; status: string; error: string | null };

/**
 * Real reply: the person reviews the exact recipient, subject and text in a dialog and
 * confirms. The server re-checks the same content, records the send before talking to the
 * mail server and never sends one message twice.
 */
export function SendReply({
  mailId,
  draft,
  dirty,
  onResult,
}: {
  mailId: string;
  draft: string;
  /** Unsaved draft edits block sending: only saved text can be approved. */
  dirty: boolean;
  onResult(result: { error?: string; notice?: string }): void;
}) {
  const repository = useDemoRepository();
  const dialog = useRef<HTMLDialogElement>(null);
  const [checked, setChecked] = useState(false),
    [pending, setPending] = useState(false),
    [record, setRecord] = useState<SendRecord | null>(null),
    [refresh, setRefresh] = useState(0),
    [files, setFiles] = useState<File[]>([]);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const tooMany = files.length > MAX_REPLY_FILES || total > MAX_REPLY_BYTES;
  const envelope = replyEnvelope(repository.state, mailId);
  const mail = repository.state.mails.find((item) => item.id === mailId);
  useEffect(() => {
    let live = true;
    fetch("/api/mail", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (!live || !Array.isArray(data?.sends)) return;
        setRecord(
          (data.sends as SendRecord[]).find((item) => item.mailId === mailId) ??
            null,
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [mailId, refresh]);
  if (!envelope || !mail) return null;
  const sentAt = (mail as { sentAt?: unknown }).sentAt;
  const uncertain =
    record && (record.status === "uncertain" || record.status === "sending");
  const run = async (
    command: Parameters<typeof repository.executeMail>[0],
    success: string,
    upload: File[] = [],
  ) => {
    setPending(true);
    const result = await repository.executeMail(command, upload);
    setPending(false);
    setRefresh((value) => value + 1);
    if (result.error) onResult({ error: result.error });
    else onResult({ notice: success });
    return !result.error;
  };
  if (mail.sent && typeof sentAt === "string")
    return (
      <span className="mail-state approved">
        Odesláno{" "}
        {new Date(sentAt).toLocaleString("cs-CZ", {
          dateStyle: "short",
          timeStyle: "short",
        })}
      </span>
    );
  if (uncertain)
    return (
      <div className="mail-send-uncertain">
        <p>
          Nevíme jistě, jestli předchozí odeslání proběhlo. Podívejte se do
          složky Odeslané ve své schránce.
        </p>
        {repository.role === "owner" ? (
          <>
            <Button
              disabled={pending}
              onClick={() =>
                void run(
                  { kind: "mail-send-resolve", mailId, outcome: "sent" },
                  "Zaznamenáno jako odeslané.",
                )
              }
            >
              Ano, e-mail odešel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                void run(
                  { kind: "mail-send-resolve", mailId, outcome: "failed" },
                  "Zaznamenáno jako neodeslané. Můžete odeslat znovu.",
                )
              }
            >
              Ne, neodešel
            </Button>
          </>
        ) : (
          <p>Výsledek potvrdí vlastník firmy.</p>
        )}
      </div>
    );
  return (
    <>
      <Button
        primary
        disabled={
          pending ||
          dirty ||
          !draft.trim() ||
          repository.readOnly ||
          !!repository.error
        }
        onClick={() => {
          setChecked(false);
          dialog.current?.showModal();
        }}
      >
        {pending ? "Odesílám…" : dirty ? "Ukládám text…" : "Odeslat odpověď…"}
      </Button>
      <dialog
        ref={dialog}
        className="mail-send-dialog"
        aria-labelledby="mail-send-title"
      >
        <h2 id="mail-send-title">Odeslat skutečný e-mail</h2>
        <dl>
          <dt>Od</dt>
          <dd>{envelope.from}</dd>
          <dt>Komu</dt>
          <dd>{envelope.to}</dd>
          <dt>Předmět</dt>
          <dd>{envelope.subject}</dd>
        </dl>
        <pre className="mail-send-body">{draft}</pre>
        <div className="mail-send-files">
          <label className="button">
            Přiložit soubory
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(event) => {
                const chosen = Array.from(event.target.files ?? []);
                event.target.value = "";
                setChecked(false);
                setFiles((previous) => [...previous, ...chosen]);
              }}
            />
          </label>
          {files.length > 0 && (
            <ul>
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`}>
                  {safeFileName(file.name)} <small>{fileSize(file.size)}</small>
                  <button
                    type="button"
                    aria-label={`Odebrat ${file.name}`}
                    onClick={() => {
                      setChecked(false);
                      setFiles(files.filter((_, i) => i !== index));
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {tooMany && (
            <p className="inbox-feedback error">
              Nejvýš {MAX_REPLY_FILES} souborů a celkem 10 MB.
            </p>
          )}
        </div>
        <label>
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => setChecked(event.target.checked)}
          />{" "}
          Zkontroloval(a) jsem adresáta, text i přílohy a chci e-mail odeslat.
        </label>
        <div className="actions">
          <Button onClick={() => dialog.current?.close()}>Zrušit</Button>
          <Button
            primary
            disabled={!checked || pending || tooMany}
            onClick={async () => {
              dialog.current?.close();
              const upload = [...files];
              const attachments = await Promise.all(
                upload.map(async (file) => ({
                  name: safeFileName(file.name),
                  size: file.size,
                  sha256: await sha256(file),
                })),
              );
              const sent = await run(
                {
                  kind: "mail-send",
                  mailId,
                  to: envelope.to,
                  subject: envelope.subject,
                  body: draft,
                  ...(attachments.length ? { attachments } : {}),
                },
                "E-mail byl odeslán.",
                upload,
              );
              if (sent) setFiles([]);
            }}
          >
            Odeslat
          </Button>
        </div>
      </dialog>
    </>
  );
}
