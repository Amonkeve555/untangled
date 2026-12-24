"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { counted } from "@/domain/czech";
import {
  customers,
  customersHref,
  customerWork,
  findCustomer,
  searchCustomers,
  type Customer,
} from "@/domain/customers";
import { beforeVat, formatMoney, formatWholeMoney } from "@/domain/totals";
import { telHref } from "@/domain/driver-sheet";
import { inboxHref } from "@/domain/inbox";

/** Rows shown at once; searching reaches the rest. */
const LIST_LIMIT = 100;
const day = (time: number) =>
  new Date(time).toLocaleDateString("cs-CZ", { timeZone: "Europe/Prague" });

/** Customers put together from their e-mails, offers and orders (docs/CUSTOMERS.md). */
export function Customers({ recordId }: { recordId?: string }) {
  const { ready, state } = useDemoRepository();
  const list = useMemo(() => (ready ? customers(state) : []), [ready, state]);
  if (!ready) return <Card role="status">Načítání zákazníků…</Card>;
  if (!recordId) return <CustomerList list={list} state={state} />;
  const customer = findCustomer(list, recordId);
  return customer ? (
    <CustomerDetail customer={customer} state={state} />
  ) : (
    <Card role="alert">
      <h2>Zákazník tu není</h2>
      <p>Jeho záznamy v této firmě nejsou, nebo byly smazané.</p>
      <Link className="button" href={customersHref()}>
        Všichni zákazníci
      </Link>
    </Card>
  );
}

function CustomerList({ list, state }: { list: Customer[]; state: DemoState }) {
  const [query, setQuery] = useState("");
  const found = searchCustomers(list, query);
  return (
    <section className="customers-workspace" aria-label="Seznam zákazníků">
      <Card>
        <div className="customers-heading">
          <label>
            Hledat zákazníka
            <input
              type="search"
              value={query}
              placeholder="Jméno, e-mail, telefon nebo zakázka…"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <Link className="button primary" href="/cases/new">
            Nová poptávka
          </Link>
        </div>
        <p className="customers-count" role="status">
          {counted(found.length, "zákazník", "zákazníci", "zákazníků")}
          {found.length > LIST_LIMIT &&
            `, zobrazeno prvních ${LIST_LIMIT}. Další najdete hledáním.`}
        </p>
        <ul className="customer-list">
          {found.slice(0, LIST_LIMIT).map((customer) => (
            <li key={customer.id}>
              <Link href={customersHref(customer.id)}>
                <span className="customer-who">
                  <strong>{customer.name}</strong>
                  <small>
                    {[customer.email, customer.phone, customer.place]
                      .filter(Boolean)
                      .join(" · ") || "Bez kontaktu"}
                  </small>
                </span>
                <span className="customer-tags">
                  {customer.conversations.some(
                    ({ state }) => state === "waiting",
                  ) && <span className="due-tag soon">E-mail čeká</span>}
                  {customer.openOffers > 0 && (
                    <span className="due-tag">
                      {counted(
                        customer.openOffers,
                        "nabídka čeká",
                        "nabídky čekají",
                        "nabídek čeká",
                      )}
                    </span>
                  )}
                  {customer.openOrders > 0 && (
                    <span className="due-tag">
                      {counted(
                        customer.openOrders,
                        "zakázka v práci",
                        "zakázky v práci",
                        "zakázek v práci",
                      )}
                    </span>
                  )}
                </span>
                <span className="customer-sum">
                  {customer.net !== "0" && (
                    <strong>{formatWholeMoney(customer.net)}</strong>
                  )}
                  <small>
                    {customer.lastAt
                      ? `Naposledy ${day(customer.lastAt)}`
                      : "Bez data"}
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {!found.length && (
          <p className="customers-empty">
            {list.length
              ? "Nikdo neodpovídá hledání."
              : "Zákazníci se tu objeví sami, jakmile přijde první poptávka nebo založíte zakázku."}
          </p>
        )}
      </Card>
      {list.length > 0 && (
        <p className="customers-note">
          Částka je součet potvrzených zakázek{beforeVat(state)}.
        </p>
      )}
    </section>
  );
}

const conversationStates = {
  waiting: "Čeká na vyřízení",
  settled: "Vyřízeno",
  none: "",
};
function CustomerDetail({
  customer,
  state,
}: {
  customer: Customer;
  state: DemoState;
}) {
  const work = customerWork(state, customer);
  const phone = telHref(customer.phone);
  return (
    <section
      className="customers-workspace"
      aria-label={`Zákazník ${customer.name}`}
    >
      <div className="case-breadcrumb">
        <Link href={customersHref()}>Všichni zákazníci</Link>
        <span aria-hidden="true">/</span>
        <strong>{customer.name}</strong>
      </div>
      <div className="customer-hero">
        <div>
          <h2>{customer.name}</h2>
          <p>
            {customer.email && (
              <a href={`mailto:${customer.email}`}>{customer.email}</a>
            )}
            {phone && <a href={phone}>{customer.phone}</a>}
            {customer.place && <span>{customer.place}</span>}
          </p>
        </div>
        <Link
          className="button primary"
          href={`/cases/new?customer=${encodeURIComponent(customer.id)}`}
        >
          Nová poptávka
        </Link>
      </div>
      <dl className="customer-figures">
        {[
          ["Zakázky v práci", customer.openOrders],
          ["Nabídky čekají", customer.openOffers],
          [
            `Zakázky${beforeVat(state) || " celkem"}`,
            formatWholeMoney(customer.net),
          ],
          ["Naposledy", customer.lastAt ? day(customer.lastAt) : "–"],
        ].map(([label, value]) => (
          <div className="card" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Card>
        <h3>Nabídky a zakázky</h3>
        {work.length ? (
          <ul className="customer-records">
            {work.map((item) => (
              <li key={item.id}>
                <Link href={item.href}>
                  <span className="customer-who">
                    <strong>{item.title}</strong>
                    <small>
                      {item.id}
                      {item.net !== null && ` · ${formatMoney(item.net)}`}
                    </small>
                  </span>
                  <span className="customer-tags">
                    {item.step?.due && (
                      <span className={`due-tag ${item.step.due.tone}`}>
                        {item.step.due.label}
                      </span>
                    )}
                    {item.step && !item.step.waiting && (
                      <span className="due-tag soon">{item.step.step}</span>
                    )}
                    <span className="due-tag">{item.state}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="customers-empty">Zatím žádná nabídka ani zakázka.</p>
        )}
      </Card>
      <Card>
        <h3>E-maily</h3>
        {customer.conversations.length ? (
          <ul className="customer-records">
            {customer.conversations.map((conversation) => (
              <li key={conversation.mailId}>
                <Link href={inboxHref(conversation.mailId)}>
                  <span className="customer-who">
                    <strong>{conversation.subject}</strong>
                    <small>
                      {counted(
                        conversation.messages,
                        "zpráva",
                        "zprávy",
                        "zpráv",
                      )}
                      {conversation.at > 0 && ` · ${day(conversation.at)}`}
                    </small>
                  </span>
                  {conversation.state !== "none" && (
                    <span className="customer-tags">
                      <span
                        className={`due-tag ${conversation.state === "waiting" ? "soon" : ""}`}
                      >
                        {conversationStates[conversation.state]}
                      </span>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="customers-empty">Žádný e-mail od tohoto zákazníka.</p>
        )}
      </Card>
    </section>
  );
}
