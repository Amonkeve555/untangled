import Link from "next/link";
import { inboxHref } from "@/domain/inbox";
import { priorityLabels } from "@/domain/mail-flags";
import { dayCount } from "@/domain/next-step";
import type { DemoState } from "@/demo/schema";
import {
  DASHBOARD_LIST_LIMIT,
  INQUIRY_WAITING_DAYS,
  attentionMails,
  caseSteps,
  dashboardSummary,
  formatMoney,
  openCaseValue,
  operationsSummary,
  stages,
} from "@/domain/dashboard";
import { Card, Button } from "@/components/ui";
import { Icon } from "@/components/icon";
/** Czech plural: 1 zpráva, 2–4 zprávy, 5+ zpráv. */
const plural = (count: number, one: string, few: string, many: string) =>
  count === 1 ? one : count >= 2 && count <= 4 ? few : many;
export function Today({
  state,
  onPipeline,
}: {
  state: DemoState;
  onPipeline: (stage?: string) => void;
}) {
  const summary = dashboardSummary(state);
  const metrics = [
    {
      label: "Nevyřízené e-maily",
      count: summary.pending,
      href: inboxHref(),
      icon: 1,
      caption: "Čekají na vaši odpověď",
    },
    {
      label: "Otevřené případy",
      count: summary.active,
      href: "/?view=pipeline",
      icon: 2,
      caption: "Od poptávky po doručení",
    },
    {
      label: "Nízké zásoby",
      count: summary.lowStock,
      href: "/inventory",
      icon: 3,
      caption: "Položky pod minimem",
    },
    {
      label: "Plánované zastávky",
      count: summary.stops,
      href: "/deliveries",
      icon: 5,
      caption: "Ve vašem rozvozovém plánu",
    },
  ];
  const mails = attentionMails(state);
  const steps = caseSteps(state);
  const stepsToTake = steps.filter((step) => !step.waiting).length;
  const openValue = openCaseValue(steps);
  const operations = operationsSummary(state);
  const { lowStock, delivery, purchases, warnings } = operations;
  const moreMails = mails.length - DASHBOARD_LIST_LIMIT;
  const moreSteps = steps.length - DASHBOARD_LIST_LIMIT;
  return (
    <>
      <div className="grid compact-kpis">
        {metrics.map((metric) => (
          <Link
            key={metric.label}
            className="card metric-card"
            href={metric.href}
          >
            <div className="metric-top">
              <small>{metric.label}</small>
              <span className="metric-icon">
                <Icon index={metric.icon} />
              </span>
            </div>
            <div className="metric">{metric.count}</div>
            <div className="metric-bottom">
              <span>{metric.caption}</span>
              <span className="metric-arrow" aria-hidden="true">
                ↗
              </span>
            </div>
          </Link>
        ))}
      </div>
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
              aria-label={`${summary.pending} ${plural(summary.pending, "nevyřízený e-mail", "nevyřízené e-maily", "nevyřízených e-mailů")}`}
            >
              {summary.pending}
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
                  {(mail.priority || mail.inquiry || !!mail.days) && (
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
                  {moreMails}{" "}
                  {plural(
                    moreMails,
                    "další zpráva",
                    "další zprávy",
                    "dalších zpráv",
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
              <p>
                {openValue
                  ? `Rozpracováno za ${formatMoney(openValue)} bez DPH.`
                  : "Co je potřeba udělat u rozpracovaných zakázek."}
              </p>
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
                {moreSteps}{" "}
                {plural(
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
                  ? `${delivery.today.runs} ${plural(delivery.today.runs, "trasa", "trasy", "tras")} · hotovo ${delivery.today.done} z ${delivery.today.stops} ${delivery.today.stops === 1 ? "zastávky" : "zastávek"}`
                  : delivery.next
                    ? `${delivery.next.label} · ${delivery.next.stops} ${plural(delivery.next.stops, "zastávka", "zastávky", "zastávek")}`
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
