import Link from "next/link";
import { inboxHref } from "@/domain/inbox";
import { priorityLabels } from "@/domain/mail-flags";
import { counted, plural } from "@/domain/czech";
import { dayCount } from "@/domain/next-step";
import type { DemoState } from "@/demo/schema";
import {
  DASHBOARD_LIST_LIMIT,
  INQUIRY_WAITING_DAYS,
  attentionMails,
  caseSteps,
  dashboardSummary,
  formatMoney,
  operationsSummary,
  stages,
} from "@/domain/dashboard";
import { Card, Button } from "@/components/ui";
import { Icon } from "@/components/icon";
import { Figures } from "./figures";
import { FirstSteps } from "./first-steps";
export function Today({
  state,
  onPipeline,
}: {
  state: DemoState;
  onPipeline: (stage?: string) => void;
}) {
  const summary = dashboardSummary(state);
  const mails = attentionMails(state);
  const steps = caseSteps(state);
  const stepsToTake = steps.filter((step) => !step.waiting).length;
  const operations = operationsSummary(state);
  const { lowStock, delivery, purchases, warnings } = operations;
  const moreMails = mails.length - DASHBOARD_LIST_LIMIT;
  const moreSteps = steps.length - DASHBOARD_LIST_LIMIT;
  return (
    <>
      <FirstSteps state={state} />
      <Figures state={state} />
      {delivery.today.open.length > 0 && (
        <Card className="today-routes">
          {delivery.today.open.map((run) => (
            <Link
              key={run.id}
              href={`/deliveries?drive=${encodeURIComponent(run.id)}`}
            >
              <span className="operation-icon">
                <Icon index={5} />
              </span>
              <span>
                <strong>
                  Dnes jede {run.label}
                  {run.driver && ` · ${run.driver}`}
                </strong>
                <small>
                  {run.done
                    ? `Hotovo ${run.done} z ${run.stops} zastávek`
                    : counted(run.stops, "zastávka", "zastávky", "zastávek")}
                </small>
              </span>
              <span className="today-route-open">
                Režim řidiče <span aria-hidden="true">→</span>
              </span>
            </Link>
          ))}
        </Card>
      )}
      <div className="today-grid">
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
              <Link className="attention-row" key={mail.id} href={mail.href}>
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
                      {mail.inquiry && (
                        <span className="dash-tag">Poptávka</span>
                      )}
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
                        <span className="dash-tag">
                          Kalkulace {mail.quoteId}
                        </span>
                      )}
                    </span>
                  )}
                </span>
                <span className="attention-arrow" aria-hidden="true">
                  ↗
                </span>
              </Link>
            ))}
          </div>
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
        <Card className="steps-card">
          <div className="section-heading">
            <div>
              <div className="eyebrow">ZAKÁZKY</div>
              <h2 className="card-heading">Další krok</h2>
              <p>Co udělat dál. Nejdřív to, co spěchá.</p>
            </div>
            <span
              className="steps-count"
              aria-label={`${stepsToTake} ${plural(stepsToTake, "zakázka čeká", "zakázky čekají", "zakázek čeká")} na váš krok`}
            >
              {stepsToTake}
            </span>
          </div>
          <div className="attention-list">
            {steps.slice(0, DASHBOARD_LIST_LIMIT).map((step) => (
              <Link className="attention-row" key={step.id} href={step.href}>
                <span className="sender-avatar stage-avatar" aria-hidden="true">
                  <span style={{ background: stages[step.stage][1] }} />
                </span>
                <span className="attention-content">
                  <strong>{step.subject}</strong>
                  <small>
                    {step.customer} <span aria-hidden="true">·</span> {step.id}
                    {step.net !== null && (
                      <>
                        {" "}
                        <span aria-hidden="true">·</span>{" "}
                        {formatMoney(step.net)}
                      </>
                    )}
                  </small>
                  <span className="attention-tags">
                    <span
                      className={`dash-tag ${step.waiting ? "calm" : "todo"}`}
                    >
                      {step.step}
                    </span>
                    {step.due && (
                      <span className={`dash-tag due-${step.due.tone}`}>
                        {step.due.label}
                      </span>
                    )}
                    {!!step.quoteDays && (
                      <span className="dash-tag">
                        Bez odpovědi {dayCount(step.quoteDays)}
                      </span>
                    )}
                  </span>
                </span>
                <span className="attention-arrow" aria-hidden="true">
                  ↗
                </span>
              </Link>
            ))}
          </div>
          {!steps.length && (
            <div className="attention-empty">
              <span aria-hidden="true">✓</span>
              <p>Žádná zakázka teď nečeká na další krok.</p>
            </div>
          )}
          {moreSteps > 0 && (
            <div className="attention-footer">
              <Link className="attention-more" href="/?view=pipeline">
                {counted(
                  moreSteps,
                  "další zakázka",
                  "další zakázky",
                  "dalších zakázek",
                )}{" "}
                v průběhu zakázek <span aria-hidden="true">↗</span>
              </Link>
            </div>
          )}
        </Card>
      </div>
      <Card className="operations-card">
        <div className="eyebrow">PROVOZNÍ PŘEHLED</div>
        <h2 className="card-heading">Další na řadě</h2>
        <p>Materiál, nákup a doprava pod kontrolou.</p>
        <div className="operations-strip">
          <Link className="operation-link" href="/inventory">
            <span className="operation-icon amber">
              <Icon index={3} />
            </span>
            <span>
              <strong>Zkontrolovat zásoby</strong>
              <small>
                {lowStock.length
                  ? `Pod minimem: ${lowStock.length} · ${lowStock.slice(0, 2).join(", ")}${lowStock.length > 2 ? ` a další ${lowStock.length - 2}` : ""}`
                  : "Všechny položky jsou nad minimem"}
              </small>
            </span>
            <span aria-hidden="true">↗</span>
          </Link>
          <Link className="operation-link" href="/purchases">
            <span className="operation-icon">
              <Icon index={4} />
            </span>
            <span>
              <strong>
                {purchases.proposed
                  ? "Schválit nákupy"
                  : purchases.awaitingReceipt
                    ? "Přijmout objednané zboží"
                    : "Nákupy"}
              </strong>
              <small>
                {purchases.proposed
                  ? `Návrhy ke schválení: ${purchases.proposed}${purchases.awaitingReceipt ? ` · čeká na příjem: ${purchases.awaitingReceipt}` : ""}`
                  : purchases.awaitingReceipt
                    ? `Čeká na příjem: ${purchases.awaitingReceipt}`
                    : "Žádný návrh nečeká na schválení"}
              </small>
            </span>
            <span aria-hidden="true">↗</span>
          </Link>
          <Link className="operation-link" href="/deliveries">
            <span className="operation-icon">
              <Icon index={5} />
            </span>
            <span>
              <strong>
                {delivery.today.stops
                  ? "Dnešní rozvoz"
                  : delivery.next
                    ? "Nejbližší rozvoz"
                    : "Naplánovat rozvozy"}
              </strong>
              <small>
                {delivery.today.stops
                  ? `${counted(delivery.today.runs, "trasa", "trasy", "tras")} · hotovo ${delivery.today.done} z ${delivery.today.stops} ${delivery.today.stops === 1 ? "zastávky" : "zastávek"}`
                  : delivery.next
                    ? `${delivery.next.label} · ${counted(delivery.next.stops, "zastávka", "zastávky", "zastávek")}`
                    : `Vybrané zastávky: ${delivery.planned}`}
                {(delivery.today.stops || delivery.next) && delivery.unscheduled
                  ? ` · bez termínu: ${delivery.unscheduled}`
                  : ""}
              </small>
            </span>
            <span aria-hidden="true">↗</span>
          </Link>
        </div>
        {warnings.length > 0 && (
          <div className="route-warnings">
            <strong id="route-warnings">Dnešní trasa potřebuje opravit</strong>
            <ul aria-labelledby="route-warnings">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
            <Link href="/deliveries">
              Otevřít rozvozy <span aria-hidden="true">↗</span>
            </Link>
          </div>
        )}
        <div className="operations-note">
          <span aria-hidden="true">✦</span>
          <p>
            Potřebujete rychlý přehled? Zeptejte se asistenta v pravém horním
            rohu.
          </p>
        </div>
      </Card>
      <Card className="journey-card">
        <div className="section-heading">
          <div>
            <div className="eyebrow">OD POPTÁVKY PO DORUČENÍ</div>
            <h2 className="card-heading">Průběh zakázek</h2>
          </div>
          <Button className="quiet-button" onClick={() => onPipeline()}>
            Zobrazit přehled <span aria-hidden="true">↗</span>
          </Button>
        </div>
        <div className="stage-mini">
          {stages.map(([label, color], i) => (
            <Button key={label} onClick={() => onPipeline(String(i))}>
              <span style={{ background: color }} />
              <strong>{summary.stages[i]}</strong>
              <small>{label}</small>
            </Button>
          ))}
        </div>
      </Card>
    </>
  );
}
