"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { settingsSnapshotHash } from "@/domain/settings";
export function ResetDemo() {
  const repository = useDemoRepository();
  const ownCompany = repository.workspaceKind === "empty";
  const connected = (repository.state.mailboxes ?? []).some(
    (box) => box.connection === "connected",
  );
  const [review, setReview] = useState<{
    expected: string;
    counts: number[];
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLButtonElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (review && !dialog.current?.open) {
      dialog.current?.showModal();
      cancel.current?.focus();
    }
    if (!review && dialog.current?.open) {
      dialog.current.close();
      opener.current?.focus();
    }
  }, [review]);
  const open = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const state = structuredClone(repository.state);
      const expected = await settingsSnapshotHash(state);
      setReview({
        expected,
        counts: [
          state.mails.length,
          state.quotes.length,
          state.orders.length,
          state.purchases.length,
        ],
      });
    } catch {
      setError("Potvrzení obnovy nelze připravit. Zkuste to znovu.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="settings-reset">
      <div className="settings-card-heading">
        <div>
          <div className="eyebrow">
            {ownCompany ? "DATA FIRMY" : "UKÁZKOVÁ DATA"}
          </div>
          <h3>
            {ownCompany
              ? "Vymazat všechno a začít znovu"
              : "Začít znovu s čistou ukázkou"}
          </h3>
        </div>
        <span className="settings-badge">
          {ownCompany ? "Nejde vrátit" : "Pouze demo"}
        </span>
      </div>
      <p className="settings-muted">
        {ownCompany
          ? "Smaže zprávy, kalkulace, zakázky, sklad, nákupy i rozvozy této firmy. Smazaná data nejde obnovit. Před potvrzením uvidíte rozsah."
          : "Obnovení vrátí fiktivní zprávy, zásoby a zakázky do výchozího stavu. Před potvrzením uvidíte rozsah změny."}
      </p>
      <Button
        ref={opener}
        disabled={
          busy ||
          !!repository.error ||
          !repository.canReset ||
          !repository.ready
        }
        onClick={open}
      >
        {ownCompany ? "Vymazat pracovní data" : "Obnovit ukázková data"}
      </Button>
      {!review && error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      <p className="settings-notice" role="status">
        {notice}
      </p>
      <dialog
        ref={dialog}
        className="settings-reset-dialog"
        aria-labelledby="reset-title"
        aria-describedby="reset-description"
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "button:not([disabled])",
            ),
          );
          const first = controls[0],
            last = controls[controls.length - 1];
          if (!first) {
            event.preventDefault();
            return;
          }
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setReview(null);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !busy) setReview(null);
        }}
      >
        <div>
          <div className="eyebrow">
            {ownCompany ? "POTVRZENÍ SMAZÁNÍ" : "POTVRZENÍ OBNOVY"}
          </div>
          <h2 id="reset-title">
            {ownCompany ? "Vymazat data této firmy?" : "Obnovit tuto ukázku?"}
          </h2>
          <p id="reset-description">
            {ownCompany ? (
              "Smažete všechna pracovní data této firmy a zůstane prázdná. Zálohu nemáme, smazaná data nejde vrátit."
            ) : (
              <>
                Odstraníte dosavadní úpravy fiktivních dat a obnovíte výchozí
                ukázku{" "}
                {repository.cloud
                  ? "v této soukromé ukázkové firmě"
                  : "v tomto prohlížeči"}
                .
              </>
            )}
          </p>
          <dl className="settings-reset-counts">
            {["E-maily", "Kalkulace", "Zakázky", "Nákupy"].map(
              (label, index) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{review?.counts[index] ?? 0}</dd>
                </div>
              ),
            )}
          </dl>
          <p className="settings-muted">
            {ownCompany
              ? "Smaže se také sklad, dodavatelé, poznámky, plán rozvozů, vozidla, konverzace asistenta a připojení e-mailových schránek. E-maily ve vaší schránce a údaje firmy zůstanou."
              : `Obnoví se také poznámky, historie, evidence dokumentů, plán rozvozů a konverzace asistenta. ${
                  connected
                    ? "Připojené e-mailové schránky se odpojí. Přihlášení zůstane zachované."
                    : "Přihlášení a nastavení připojení zůstanou zachované."
                }`}
          </p>
          {repository.cloud && (
            <p className="settings-muted">
              Historie schválení a správy firmy zůstane zachovaná.
            </p>
          )}
          {error && (
            <p className="settings-error" role="alert">
              {error}
            </p>
          )}
          <div className="settings-dialog-actions">
            <Button
              ref={cancel}
              disabled={busy}
              onClick={() => setReview(null)}
            >
              Zrušit
            </Button>
            <Button
              primary
              disabled={
                busy || !!repository.error || !repository.canReset || !review
              }
              onClick={async () => {
                if (!review) return;
                setBusy(true);
                setError("");
                try {
                  const result = await repository.executeSettings({
                    kind: "demo-reset",
                    acknowledged: true,
                    expected: review.expected,
                  });
                  if (result.error) {
                    setError(result.error);
                    return;
                  }
                  setReview(null);
                  setNotice(
                    ownCompany
                      ? "Data firmy jsou vymazaná."
                      : "Ukázková data byla obnovena.",
                  );
                } catch {
                  setError(
                    ownCompany
                      ? "Data se nepodařilo vymazat. Zkuste to znovu."
                      : "Ukázková data se nepodařilo obnovit. Zkuste to znovu.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {ownCompany
                ? busy
                  ? "Mažu data…"
                  : "Ano, vymazat data"
                : busy
                  ? "Obnovování…"
                  : "Ano, obnovit data"}
            </Button>
          </div>
        </div>
      </dialog>
    </Card>
  );
}
