"use client";
import { DueDateCard } from "@/features/orders/due-date";
import { normalizeRuns, pragueDate } from "@/domain/delivery-runs";
import { invoiceLabel } from "@/domain/billing";
import { nextStep } from "@/domain/next-step";
import Link from "next/link";
import type { CaseViewProps } from "./types";
import { CaseOverview } from "./overview";
import { CaseCommunication } from "./communication";
import { CaseCalculation } from "./calculation";
import { CasePurchasing } from "./purchasing";
import { CaseDelivery } from "./delivery";
import { CaseDocuments } from "./documents";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Card } from "@/components/ui";
import {
  useCompanyLabel,
  useDemoRepository,
  useOwnCompany,
} from "@/demo/repository";
import { caseHref, caseRecord, orderIsPlanned } from "@/demo/case-adapter";
import {
  caseShortages,
  caseTotals,
  parseCaseNumber,
  type CaseCommand,
} from "@/domain/cases";
import { formatMoney } from "@/domain/dashboard";
import { formatGross, hasVat, vatLabel, vatRate } from "@/domain/totals";
import { customersHref } from "@/domain/customers";
import { inboxHref } from "@/domain/inbox";
import { isWrittenInquiry } from "@/domain/mail-flags";
import { offerStatus } from "@/domain/offer";
import { WrittenInquiry } from "./inquiry";

const sections = [
  ["overview", "Přehled"],
  ["communication", "Komunikace"],
  ["calculation", "Kalkulace"],
  ["purchasing", "Nákup"],
  ["delivery", "Rozvoz"],
  ["documents", "Dokumenty"],
] as const;
export function CaseWorkspace({ quoteId }: { quoteId?: string }) {
  const repository = useDemoRepository();
  const selected = quoteId;
  if (!repository.ready) return <Card role="status">Načítání zakázky…</Card>;
  if (
    selected &&
    repository.state.quotes.some((quote) => quote.id === selected)
  )
    return <CaseDetail key={selected} quoteId={selected} />;
  return (
    <section className="case-workspace" aria-label="Zakázky a kalkulace">
      {selected && (
        <Card role="alert">
          <h2>Zakázka není dostupná</h2>
          <p>
            Záznam neexistuje v tomto pracovním prostoru. Vyberte jinou zakázku
            nebo se vraťte do schránky.
          </p>
        </Card>
      )}
      <div className="case-list-heading">
        <div>
          <h2>Zakázky a kalkulace</h2>
          <p>
            Od poptávky až po doručení. Každý případ má vlastní souvislosti.
          </p>
        </div>
        <div className="case-actions">
          <Link className="button primary" href="/cases/new">
            Nová poptávka
          </Link>
          <Link className="button" href="/inbox">
            Vybrat z e-mailů ↗
          </Link>
        </div>
      </div>
      <div className="case-card-grid">
        {repository.state.quotes.map((quote) => (
          <Card key={quote.id}>
            <small>
              {quote.id} / {offerStatus(quote)}
            </small>
            <h3>{quote.customer}</h3>
            <p>{quote.subject}</p>
            <strong>
              {formatGross(caseTotals(quote).gross, vatRate(quote))}
            </strong>
            <Link className="button" href={caseHref(quote.id)}>
              Otevřít zakázku ↗
            </Link>
          </Card>
        ))}
      </div>
      {!repository.state.quotes.length && (
        <Card>
          <h3>Zatím tu nejsou žádné kalkulace</h3>
          <p>
            Otevřete poptávku v E-mailech, nebo zapište novou, když zákazník
            zavolá či přijde.
          </p>
        </Card>
      )}
      <p className="case-muted">
        Samostatné zakázky bez kalkulace najdete v{" "}
        <Link href="/orders">přehledu zakázek</Link>.
      </p>
    </section>
  );
}

function CaseDetail({ quoteId }: { quoteId: string }) {
  const repository = useDemoRepository();
  const router = useRouter(),
    params = useSearchParams();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(0);
  const [verified, setVerified] = useState(false);
  const [documentName, setDocumentName] = useState("");
  const versions = useRef<Record<string, number>>({});
  const ownCompany = useOwnCompany(),
    label = useCompanyLabel();
  const dirty = Object.keys(drafts).length > 0;
  // Signed-in saves are server round trips, so free text is saved once the person pauses.
  const waiting = useRef<
    Record<
      string,
      { timer: ReturnType<typeof setTimeout>; settle(save: boolean): void }
    >
  >({});
  const saveNow = () => {
    for (const [key, item] of Object.entries(waiting.current)) {
      clearTimeout(item.timer);
      delete waiting.current[key];
      item.settle(true);
    }
  };
  // Leaving the page right after typing saves the text instead of dropping it.
  useEffect(() => saveNow, []);
  useEffect(() => {
    if (!dirty) return;
    const leave = (event: BeforeUnloadEvent) => {
      saveNow();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
  const record = caseRecord(repository.state, quoteId);
  if (!record) return <Card role="alert">Zakázka už není dostupná.</Card>;
  const { state, quote, mail, order, purchases } = record;
  const totals = caseTotals(quote),
    shortages = caseShortages(state, quote);
  const section =
    sections.find(([key]) => key === params.get("section"))?.[0] ?? "overview";
  const locked = quote.state !== "Koncept",
    taxed = hasVat(vatRate(quote));
  const blocked =
    !!repository.error || repository.readOnly || pending > 0 || dirty;
  const ready =
    !!order && ["Připraveno", "V rozvozu", "Dokončeno"].includes(order.status);
  const planned = !!order && orderIsPlanned(state, order.id!);
  const go = (next: string) =>
    router.push(caseHref(quoteId, next), { scroll: false });
  const run = async (command: CaseCommand, message = "") => {
    setPending((count) => count + 1);
    setError("");
    setNotice("");
    try {
      const result = await repository.executeCase(command);
      if (result.error) {
        setError(result.error);
        return false;
      }
      if (message) setNotice(message);
      return true;
    } finally {
      setPending((count) => count - 1);
    }
  };
  const field = async (key: string, value: string, command: CaseCommand) => {
    const version = (versions.current[key] ?? 0) + 1;
    versions.current[key] = version;
    setDrafts((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
    if (command.kind === "edit-line") {
      try {
        parseCaseNumber(value, command.field === "qty");
      } catch (error) {
        setErrors((previous) => ({
          ...previous,
          [key]:
            error instanceof Error ? error.message : "Zkontrolujte hodnotu.",
        }));
        return;
      }
    }
    if (command.kind === "customer" && !value.trim()) {
      setErrors((previous) => ({ ...previous, [key]: "Vyplňte zákazníka." }));
      return;
    }
    if (
      repository.cloud &&
      ["reply", "notes", "place", "customer", "discount"].includes(command.kind)
    ) {
      const typing = waiting.current[key];
      if (typing) {
        clearTimeout(typing.timer);
        typing.settle(false);
      }
      const paused = await new Promise<boolean>((settle) => {
        waiting.current[key] = {
          settle,
          timer: setTimeout(() => {
            delete waiting.current[key];
            settle(true);
          }, 600),
        };
      });
      if (!paused) return;
    }
    const ok = await run(command);
    if (ok && versions.current[key] === version)
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
  };
  const action = (
    kind:
      | "approve-quote"
      | "revise"
      | "confirm"
      | "prepare-purchases"
      | "approve-reply"
      | "plan"
      | "dispatch"
      | "deliver",
    message: string,
  ) => run({ kind, quoteId }, message);
  const written = isWrittenInquiry(mail);
  const sourceLink = written ? (
    <Button className="button" onClick={() => go("communication")}>
      Zobrazit poptávku
    </Button>
  ) : (
    <Link
      className="button"
      href={inboxHref(mail.id)}
      data-action={`mail:${quote.mail}`}
    >
      Zdrojový e-mail ↗
    </Link>
  );
  const approveActions = (
    <div className="case-actions">
      {quote.state === "Koncept" && (
        <Button
          primary
          disabled={blocked}
          data-action="qsend"
          onClick={() =>
            action(
              "approve-quote",
              "Nabídka schválena. Odeslání pouze simulováno.",
            )
          }
        >
          Schválit a odeslat nabídku (demo)
        </Button>
      )}
      {quote.state === "Nabídka odeslána" && (
        <>
          <Button
            primary
            disabled={blocked}
            data-action="qconfirm"
            onClick={() =>
              action("confirm", "Potvrzená zakázka vytvořena (demo).")
            }
          >
            Zákazník potvrdil – vytvořit zakázku
          </Button>
          <Button
            disabled={blocked}
            onClick={() =>
              action("revise", "Nová revize je připravena k úpravám.")
            }
          >
            Vytvořit novou revizi
          </Button>
        </>
      )}
      {quote.state === "Zakázka potvrzena" && (
        <Button onClick={() => go("purchasing")}>
          Zkontrolovat materiál a nákup
        </Button>
      )}
    </div>
  );
  const next = nextStep(normalizeRuns(state), { quote, order }, pragueDate());
  const viewProps: CaseViewProps = {
    state,
    quoteId,
    quote,
    mail,
    order,
    purchases,
    totals,
    shortages,
    locked,
    blocked,
    ready,
    planned,
    pending,
    drafts,
    errors,
    verified,
    setVerified,
    documentName,
    setDocumentName,
    next,
    go,
    run,
    field,
    action,
    report: (result) => {
      setError(result.error ?? "");
      setNotice(result.notice ?? "");
    },
    ownCompany,
    label,
    sourceLink,
    approveActions,
  };
  return (
    <section className="case-workspace" aria-label={`Zakázka ${quote.id}`}>
      <div className="case-breadcrumb">
        <Link href="/cases">Všechny kalkulace</Link>
        <span aria-hidden="true">/</span>
        <strong>{quote.id}</strong>
        <span>Revize {quote.version ?? 1}</span>
      </div>
      <div className="case-hero">
        <div className="case-hero-main">
          <div>
            <small>OD POPTÁVKY PO DORUČENÍ</small>
            <h2>{quote.customer}</h2>
            <p>{quote.subject}</p>
          </div>
          <span
            className={`case-status ${order?.status === "Dokončeno" ? "done" : ""}`}
          >
            {order?.status ?? offerStatus(quote)}
          </span>
        </div>
        <div className="case-progress">
          {[
            written ? "Poptávka" : "E-mail",
            "Kalkulace",
            "Nabídka",
            "Zakázka",
            "Materiál",
            "Doručení",
          ].map((label, index) => (
            <span
              key={label}
              className={
                [
                  true,
                  true,
                  locked,
                  !!order,
                  ready,
                  order?.status === "Dokončeno",
                ][index]
                  ? "complete"
                  : ""
              }
            >
              <i aria-hidden="true">{index + 1}</i>
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="case-toolbar">
        <div className="case-tabs" role="tablist" aria-label="Části zakázky">
          {sections.map(([key, label], index) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`case-tab-${key}`}
              aria-selected={section === key}
              aria-controls="case-panel"
              tabIndex={section === key ? 0 : -1}
              data-action={`section:${index}`}
              onClick={() => go(key)}
              onKeyDown={(event) => {
                let nextIndex: number | undefined;
                if (event.key === "ArrowRight")
                  nextIndex = (index + 1) % sections.length;
                if (event.key === "ArrowLeft")
                  nextIndex = (index + sections.length - 1) % sections.length;
                if (event.key === "Home") nextIndex = 0;
                if (event.key === "End") nextIndex = sections.length - 1;
                if (nextIndex !== undefined) {
                  event.preventDefault();
                  go(sections[nextIndex][0]);
                  document
                    .getElementById(`case-tab-${sections[nextIndex][0]}`)
                    ?.focus();
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="case-save-state" role="status">
          {pending
            ? "Ukládám změny…"
            : dirty
              ? "Změny zatím nejsou uložené"
              : repository.cloud
                ? "Uloženo v pracovním prostoru"
                : "Uloženo v tomto prohlížeči"}
        </span>
      </div>
      {(error || Object.values(errors)[0]) && (
        <p className="case-error" role="alert">
          {Object.values(errors)[0] || error}
        </p>
      )}
      {notice && (
        <p className="case-notice" role="status">
          {notice}
        </p>
      )}
      <div className="case-detail-layout">
        <div
          className="case-content"
          role="tabpanel"
          id="case-panel"
          aria-labelledby={`case-tab-${section}`}
          tabIndex={0}
        >
          {section === "overview" && <CaseOverview {...viewProps} />}
          {section === "communication" &&
            (written ? (
              <WrittenInquiry {...viewProps} />
            ) : (
              <CaseCommunication {...viewProps} />
            ))}
          {section === "calculation" && <CaseCalculation {...viewProps} />}
          {section === "purchasing" && <CasePurchasing {...viewProps} />}
          {section === "delivery" && <CaseDelivery {...viewProps} />}
          {section === "documents" && <CaseDocuments {...viewProps} />}
        </div>
        <div
          className="case-side"
          role="complementary"
          aria-label="Obchodní přehled zakázky"
        >
          <Card>
            <div className="eyebrow">OBCHODNÍ PŘEHLED</div>
            <small>{taxed ? "Celkem s DPH" : "Celkem"}</small>
            <strong className="case-gross">{formatMoney(totals.gross)}</strong>
            <dl>
              {Number(totals.discount) > 0 && (
                <div>
                  <dt>Sleva</dt>
                  <dd>−{formatMoney(totals.discount)}</dd>
                </div>
              )}
              {taxed && (
                <div>
                  <dt>Bez DPH</dt>
                  <dd>{formatMoney(totals.net)}</dd>
                </div>
              )}
              <div>
                <dt>Nákupní náklady</dt>
                <dd>{formatMoney(totals.cost)}</dd>
              </div>
              <div>
                <dt>Hrubý rozdíl</dt>
                <dd>{formatMoney(totals.profit)}</dd>
              </div>
              <div>
                <dt>Marže</dt>
                <dd>{totals.margin.replace(".", ",")} %</dd>
              </div>
            </dl>
            <p className="case-muted">
              {taxed &&
                `${ownCompany ? "" : "Ukázkové "}${vatLabel(vatRate(quote))}. `}
              Marže je rozdíl prodeje a nákladů vůči prodejní ceně.
            </p>
          </Card>
          <Card>
            <div className="eyebrow">DALŠÍ KROK</div>
            <h3>{next.label}</h3>
            <p className="case-muted">
              {ownCompany
                ? "Zákazníkovi ani dodavateli se nic neposílá samo."
                : "Všechny obchodní akce jsou simulované. Živá AI není zapnutá."}
            </p>
            <Button onClick={() => go(next.section)}>Zobrazit detail ↗</Button>
          </Card>
          {order && (
            <DueDateCard order={order} state={state} disabled={dirty} />
          )}
          <Card>
            <h3>Propojené záznamy</h3>
            <dl>
              <div>
                <dt>Nabídka</dt>
                <dd>{quote.id}</dd>
              </div>
              <div>
                <dt>Nákupy</dt>
                <dd>{purchases.length}</dd>
              </div>
              <div>
                <dt>Zakázka</dt>
                <dd>{order?.status ?? "Nepotvrzeno"}</dd>
              </div>
              {order && (
                <div>
                  <dt>Fakturace</dt>
                  <dd>{invoiceLabel(order)}</dd>
                </div>
              )}
            </dl>
            <div className="case-side-links">
              {sourceLink}
              <Link className="button" href={customersHref(quote.id)}>
                Karta zákazníka ↗
              </Link>
              <Link className="button" href="/?view=pipeline">
                Průběh zakázek ↗
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
