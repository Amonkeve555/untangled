"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDemoRepository, useOwnCompany } from "@/demo/repository";
import {
  approveDemoReply,
  editDemoReply,
  ensureDemoQuote,
  filterRecipientMails,
  inboxMails,
  inboxRecipients,
  mailRecipient,
} from "@/domain/inbox";
import { caseHref } from "@/demo/case-adapter";
import { Button } from "@/components/ui";
import { Icon } from "@/components/icon";
import { useAiConnection } from "@/features/ai/client";
import { MailSyncButton } from "@/features/mail/sync-button";
import { SendReply } from "@/features/mail/send-reply";
import { MailListActions } from "@/features/mail/list-actions";
import { MailAttachments } from "@/features/mail/attachments";
import { MailBulkBar, MailFiltersBar } from "@/features/mail/bulk-bar";
import {
  MailBody,
  ThreadEntries,
  threadTimeline,
} from "@/features/mail/thread";
import {
  conversationQuote,
  setConversationHandled,
} from "@/domain/conversations";
import { mailThread, splitQuoted, threadSizes } from "@/domain/mail-thread";
import { replyAddress, replyEnvelope } from "@/domain/mail-sync";
import { customers, customersHref, findCustomer } from "@/domain/customers";
import { sentOffers } from "@/domain/offer";
import {
  isAnswered,
  isHandled,
  isInquiry,
  isRealMail,
  filterMails,
  isUnread,
  markMailRead,
  type MailFilters,
  senderParts,
  setMailInquiry,
  todoMails,
} from "@/domain/mail-flags";
export function Inbox() {
  const router = useRouter();
  const repository = useDemoRepository(),
    params = useSearchParams();
  const recipientAddress = params.get("recipient") ?? undefined;
  const unassigned = params.get("unassigned") === "1";
  const todo = params.get("todo") === "1";
  const addresses = inboxRecipients(repository.state);
  const filtered = filterRecipientMails(
    repository.state,
    recipientAddress,
    unassigned,
  );
  // Real mailboxes: newest message first. Fictional samples keep their order.
  const realMail = (repository.state.mailboxes ?? []).some(
    (box) => box.connection === "connected",
  );
  // Deleting hides the message at once; it comes back only if the server refuses.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // A failed delete is reported next to the list, where the person clicked.
  const [listError, setListError] = useState("");
  const visible = filtered.filter((mail) => !hidden.has(mail.id));
  // Sorted by when the message arrived, so older mail loaded later goes down the list.
  const ordered = realMail ? newestFirst(visible) : visible;
  const [filters, setFilters] = useState<MailFilters>({});
  const messages = filterMails(todo ? todoMails(ordered) : ordered, filters);
  // Ticked rows for bulk actions; only ones still shown count.
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const checkedMails = messages.filter((mail) => checked.has(mail.id));
  const allChecked =
    messages.length > 0 && checkedMails.length === messages.length;
  const toggleChecked = (id: string, on: boolean) =>
    setChecked((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const recipient = (mail: (typeof repository.state.mails)[number]) =>
    mailRecipient(repository.state, mail) ?? "Adresa není přiřazena";
  const requested = params.get("mail");
  const selected = requested
    ? messages.find((mail) => mail.id === requested)
    : messages[0];
  const [unsaved, setUnsaved] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const ai = useAiConnection();
  const ownCompany = useOwnCompany();
  const subject = useRef<HTMLHeadingElement>(null);
  const explicit = params.has("mail");
  const selectedId = selected?.id;
  useEffect(() => {
    if (
      explicit &&
      selectedId &&
      window.matchMedia("(max-width: 760px)").matches
    )
      subject.current?.focus();
  }, [explicit, selectedId]);
  const navigate = (
    id?: string,
    nextAddress = recipientAddress,
    nextUnassigned = unassigned,
    nextTodo = todo,
  ) => {
    const query = new URLSearchParams();
    if (nextTodo) query.set("todo", "1");
    if (nextAddress) query.set("recipient", nextAddress);
    if (nextUnassigned) query.set("unassigned", "1");
    if (id) query.set("mail", id);
    setNotice("");
    setError("");
    // Native history: switching messages never asks the server for the page again.
    window.history.pushState(
      null,
      "",
      "/inbox" + (query.size ? `?${query}` : ""),
    );
  };
  // Opening a message marks it read once; "mark unread" then sticks while it stays open.
  const autoRead = useRef<string | null>(null);
  useEffect(() => {
    if (!repository.ready || !selected || autoRead.current === selected.id)
      return;
    autoRead.current = selected.id;
    if (isUnread(selected) && !repository.readOnly && !repository.error)
      void repository.update((state) => markMailRead(state, selected.id, true));
  }, [repository, selected]);
  const triage = async (change: Parameters<typeof repository.update>[0]) => {
    const result = await repository.update(change);
    setError(result.error ?? "");
  };
  const draftVersions = useRef<Record<string, number>>({});
  const [pending, setPending] = useState(false);
  // Typing saves once the person pauses instead of on every keystroke, so the send
  // button is not blocked by a queue of whole-workspace saves.
  const draftTimers = useRef<
    Record<string, { timer: ReturnType<typeof setTimeout>; value: string }>
  >({});
  const cancelTimer = (id: string) => {
    const pendingSave = draftTimers.current[id];
    if (pendingSave) clearTimeout(pendingSave.timer);
    delete draftTimers.current[id];
  };
  const typeDraft = (id: string, value: string) => {
    // Local saves are instant; only cloud saves (a server round trip each) wait for a pause.
    if (!repository.cloud) return void changeDraft(id, value);
    setUnsaved((previous) => ({ ...previous, [id]: value }));
    cancelTimer(id);
    draftTimers.current[id] = {
      value,
      timer: setTimeout(() => void changeDraft(id, value), 600),
    };
  };
  // Leaving the inbox saves what was typed instead of dropping it.
  const saveLater = useRef(repository.update);
  useEffect(() => {
    saveLater.current = repository.update;
  });
  // Closing or reloading the tab right after typing: save now and ask the browser to wait.
  useEffect(() => {
    const flushOnLeave = (event: BeforeUnloadEvent) => {
      const waiting = Object.entries(draftTimers.current);
      if (!waiting.length) return;
      for (const [id, pendingSave] of waiting) {
        clearTimeout(pendingSave.timer);
        delete draftTimers.current[id];
        void saveLater.current((state) =>
          editDemoReply(state, id, pendingSave.value),
        );
      }
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", flushOnLeave);
    return () => window.removeEventListener("beforeunload", flushOnLeave);
  }, []);
  useEffect(() => {
    const timers = draftTimers.current;
    return () => {
      for (const [id, pendingSave] of Object.entries(timers)) {
        clearTimeout(pendingSave.timer);
        void saveLater.current((state) =>
          editDemoReply(state, id, pendingSave.value),
        );
      }
    };
  }, []);
  const changeDraft = async (id: string, value: string) => {
    cancelTimer(id);
    const version = (draftVersions.current[id] ?? 0) + 1;
    draftVersions.current[id] = version;
    setUnsaved((previous) => ({ ...previous, [id]: value }));
    const result = await repository.update((state) =>
      editDemoReply(state, id, value),
    );
    setError(result.error ?? "");
    setNotice("");
    setUnsaved((previous) => {
      const next = { ...previous };
      if (result.error && draftVersions.current[id] === version)
        next[id] = value;
      else if (draftVersions.current[id] === version) delete next[id];
      return next;
    });
    return !result.error;
  };
  const draft = selected ? (unsaved[selected.id] ?? selected.draft) : "";
  const approve = async () => {
    if (!selected) return;
    setPending(true);
    const result = await repository.update((state) =>
      approveDemoReply(state, selected.id, draft),
    );
    setPending(false);
    setError(result.error ?? "");
    if (!result.error) {
      setNotice("Odpověď schválena. Odeslání pouze simulováno.");
      setUnsaved((previous) => {
        const next = { ...previous };
        delete next[selected.id];
        return next;
      });
    }
  };
  const openQuote = async () => {
    if (!selected) return;
    let index = -1;
    setPending(true);
    const result = await repository.update((state) => {
      const open = conversationQuote(state, selected.id);
      if (open) {
        index = state.quotes.indexOf(open);
        return editDemoReply(state, selected.id, draft);
      }
      // A calculation makes the message an inquiry.
      const marked = isRealMail(selected)
        ? setMailInquiry(state, selected.id, true)
        : state;
      const next = ensureDemoQuote(
        editDemoReply(marked, selected.id, draft),
        selected.id,
      );
      index = next.quoteIndex;
      return next.state;
    });
    setPending(false);
    setError(result.error ?? "");
    if (!result.error && index >= 0)
      router.push(caseHref(result.state!.quotes[index].id, "calculation"));
  };
  const requestSuggestion = async () => {
    if (!selected) return;
    const id = selected.id;
    const answer = await ai.request({ task: "reply", mailId: id });
    if (answer) setSuggestion({ id, text: answer });
  };
  // Drafts are typed outside this state, so the list is put together only after a save.
  const knownCustomers = useMemo(
    () => (repository.ready ? customers(repository.state) : []),
    [repository.ready, repository.state],
  );
  if (!repository.ready)
    return (
      <div className="card inbox-placeholder" role="status">
        Načítání zpráv…
      </div>
    );
  const existing = selected && conversationQuote(repository.state, selected.id);
  const approved =
    !!selected && isAnswered(selected) && unsaved[selected.id] === undefined;
  // A message from a connected mailbox gets a real reply instead of the demo approval.
  const real = !!selected && isRealMail(selected);
  const live = real && !!replyEnvelope(repository.state, selected.id);
  const liveSent = real && isAnswered(selected);
  const handled = !!selected && isHandled(selected);
  const sender = senderParts(selected?.from ?? "");
  const thread = selected ? mailThread(repository.state, selected.id) : [];
  const address = selected && replyAddress(selected)?.toLowerCase();
  const customer = address
    ? knownCustomers.find(({ email }) => email === address)
    : selected && findCustomer(knownCustomers, selected.id);
  const timeline = selected
    ? threadTimeline(thread, selected.id, sentOffers(repository.state, thread))
    : { before: [], after: [] };
  const threadSize = threadSizes(repository.state);
  const receivedAt = (selected as { receivedAt?: unknown } | undefined)
    ?.receivedAt;
  const received =
    typeof receivedAt === "string" && !Number.isNaN(Date.parse(receivedAt))
      ? new Date(receivedAt).toLocaleString("cs-CZ", {
          dateStyle: "short",
          timeStyle: "short",
        })
      : null;
  return (
    <section className="inbox-workspace" aria-label="E-mailová schránka">
      <div className="inbox-toolbar">
        <div
          className="provider-filters"
          aria-label="Filtrovat podle příjemní adresy"
        >
          <Button
            aria-pressed={!recipientAddress && !unassigned && !todo}
            onClick={() => navigate(undefined, "", false, false)}
          >
            Vše<span>{inboxMails(repository.state).length}</span>
          </Button>
          {addresses.map((address) => (
            <Button
              key={address}
              aria-pressed={recipientAddress === address && !todo}
              onClick={() => navigate(undefined, address, false, false)}
            >
              {address}
              <span>
                {filterRecipientMails(repository.state, address).length}
              </span>
            </Button>
          ))}
          {inboxMails(repository.state).some(
            (mail) => !mailRecipient(repository.state, mail),
          ) && (
            <Button
              aria-pressed={unassigned && !todo}
              onClick={() => navigate(undefined, "", true, false)}
            >
              Bez přiřazené adresy
              <span>
                {filterRecipientMails(repository.state, undefined, true).length}
              </span>
            </Button>
          )}
          <Button
            aria-pressed={todo}
            onClick={() => navigate(undefined, "", false, !todo)}
          >
            K vyřešení
            <span>{todoMails(repository.state.mails).length}</span>
          </Button>
        </div>
        {repository.cloud ? (
          <MailSyncButton />
        ) : (
          <span className="inbox-demo-label">
            <span />
            Ukázková schránka
          </span>
        )}
      </div>
      <div className="inbox-layout" data-detail={explicit}>
        <div className="card inbox-list">
          <div className="inbox-list-heading">
            <h2>Zprávy</h2>
            <span>{messages.length}</span>
          </div>
          <MailFiltersBar filters={filters} onChange={setFilters} />
          {messages.length > 0 && (
            <label className="mail-check-all">
              <span className="mail-check">
                <input
                  type="checkbox"
                  checked={allChecked}
                  ref={(input) => {
                    if (input)
                      input.indeterminate =
                        checkedMails.length > 0 && !allChecked;
                  }}
                  onChange={(event) => {
                    const on = event.target.checked;
                    setChecked(
                      on ? new Set(messages.map((mail) => mail.id)) : new Set(),
                    );
                  }}
                />
                <span aria-hidden="true" />
              </span>
              Označit vše
            </label>
          )}
          {checkedMails.length > 0 && (
            <MailBulkBar
              selected={checkedMails}
              onClear={() => setChecked(new Set())}
              onDeleteStart={(ids) => {
                setHidden((previous) => new Set([...previous, ...ids]));
                if (selected && ids.includes(selected.id)) navigate();
              }}
              onResult={(result) => {
                if (result.error)
                  setHidden((previous) => {
                    const next = new Set(previous);
                    for (const mail of checkedMails) next.delete(mail.id);
                    return next;
                  });
                setListError(result.error ?? "");
                setError(result.error ?? "");
                setNotice(result.notice ?? "");
              }}
            />
          )}
          {listError && (
            <p className="inbox-feedback error" role="alert">
              {listError}
            </p>
          )}
          {messages.length ? (
            <ul>
              {messages.map((mail) => (
                <li
                  key={mail.id}
                  className={`mail-list-row${isUnread(mail) ? " unread" : ""}${checked.has(mail.id) ? " checked" : ""}`}
                >
                  <div className="mail-row-bar">
                    <label className="mail-check mail-row-check">
                      <input
                        type="checkbox"
                        aria-label={`Vybrat: ${mail.subject}`}
                        checked={checked.has(mail.id)}
                        onChange={(event) => {
                          const on = event.target.checked;
                          toggleChecked(mail.id, on);
                        }}
                      />
                      <span aria-hidden="true" />
                    </label>
                    <MailListActions
                      mail={mail}
                      conversationSize={threadSize(mail)}
                      onResult={(result) => {
                        if (result.error)
                          setHidden((previous) => {
                            const next = new Set(previous);
                            next.delete(mail.id);
                            for (const item of mailThread(
                              repository.state,
                              mail.id,
                            ))
                              next.delete(item.id);
                            return next;
                          });
                        setListError(
                          result.error
                            ? `„${mail.subject}“: ${result.error}`
                            : "",
                        );
                        setError(result.error ?? "");
                        setNotice(result.notice ?? "");
                      }}
                      onDeleteStart={(conversation) => {
                        setHidden((previous) => {
                          const next = new Set(previous).add(mail.id);
                          if (conversation)
                            for (const item of mailThread(
                              repository.state,
                              mail.id,
                            ))
                              next.add(item.id);
                          return next;
                        });
                        if (selected?.id === mail.id) navigate();
                      }}
                      onDeleted={() => {}}
                    />
                  </div>
                  <button
                    className={`mail-list-item${selected?.id === mail.id ? " selected" : ""}${isUnread(mail) ? " unread" : ""}`}
                    aria-pressed={selected?.id === mail.id}
                    onClick={() => navigate(mail.id)}
                  >
                    <span className="mail-list-top">
                      <strong>
                        {isUnread(mail) && (
                          <span className="mail-unread-dot">
                            <span className="sr-only">Nepřečteno: </span>
                          </span>
                        )}
                        {senderParts(mail.from).name}
                      </strong>
                    </span>
                    <span className="mail-list-subject">
                      {mail.subject}
                      {threadSize(mail) > 1 && (
                        <span
                          className="mail-thread-count"
                          title="Zpráv v konverzaci"
                        >
                          {threadSize(mail)}
                        </span>
                      )}
                    </span>
                    <span className="mail-list-preview">
                      {splitQuoted(mail.body).text}
                    </span>
                    <span className="mail-list-bottom">
                      <span className="mail-provider">
                        <Icon index={1} />
                        {recipient(mail)}
                      </span>
                      <span className="mail-list-badges">
                        {isRealMail(mail) ? (
                          isAnswered(mail) || isHandled(mail) ? (
                            <span className="mail-state approved">
                              {isAnswered(mail) ? "Odpovězeno" : "Vyřízeno"}
                            </span>
                          ) : (
                            isInquiry(mail) && (
                              <span className="mail-state">Poptávka</span>
                            )
                          )
                        ) : (
                          <span
                            className={`mail-state${mail.sent || isHandled(mail) ? " approved" : ""}`}
                          >
                            {mail.sent || isHandled(mail) ? "Vyřízeno" : "Čeká"}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="inbox-empty">
              <Icon index={1} />
              <p>Žádné zprávy k zobrazení.</p>
            </div>
          )}
          <div className="inbox-list-footer">
            {realMail
              ? "Připojená schránka · odpovědi až po vašem potvrzení"
              : ownCompany
                ? "Zatím není připojená žádná schránka"
                : "Ukázkové schránky · bez živého připojení"}
          </div>
        </div>
        <div className="inbox-reader">
          {selected ? (
            <>
              <Button className="mail-back" onClick={() => navigate()}>
                ← Zpět na zprávy
              </Button>
              {timeline.before.length > 0 && (
                <section aria-label="Dřívější zprávy v konverzaci">
                  <p className="mail-thread-label">
                    Dřívější zprávy v konverzaci
                  </p>
                  <ThreadEntries
                    entries={timeline.before}
                    onOpen={(id) => navigate(id)}
                  />
                </section>
              )}
              <article
                className="card mail-message"
                aria-labelledby="mail-subject"
              >
                <div className="mail-message-meta">
                  <span className="mail-provider">
                    <Icon index={1} />
                    {recipient(selected)}
                  </span>
                  <span
                    className={`mail-state${approved || handled ? " approved" : ""}`}
                  >
                    {approved
                      ? real
                        ? "Odpověď odeslána"
                        : "Odpověď schválena (demo)"
                      : handled
                        ? "Vyřízeno bez odpovědi"
                        : "Čeká na odpověď"}
                  </span>
                </div>
                <div className="mail-triage">
                  {isRealMail(selected) && (
                    <label className="mail-settings-option">
                      <input
                        type="checkbox"
                        role="switch"
                        className="mail-switch-input"
                        disabled={repository.readOnly || !!repository.error}
                        checked={isInquiry(selected)}
                        onChange={(event) => {
                          // Read now: the change runs later, after React has reset the box.
                          const inquiry = event.target.checked;
                          void triage((state) =>
                            setMailInquiry(state, selected.id, inquiry),
                          );
                        }}
                      />
                      <span className="mail-switch" aria-hidden="true" />
                      Je to poptávka
                    </label>
                  )}
                  {!isAnswered(selected) && (
                    <Button
                      className="mail-handled"
                      disabled={repository.readOnly || !!repository.error}
                      onClick={() =>
                        void triage((state) =>
                          setConversationHandled(state, selected.id, !handled),
                        )
                      }
                    >
                      {handled
                        ? "Vrátit mezi nevyřízené"
                        : "Vyřízeno bez odpovědi"}
                    </Button>
                  )}
                </div>
                <h2 ref={subject} id="mail-subject" tabIndex={-1}>
                  {selected.subject}
                </h2>
                <div className="mail-sender">
                  <span className="sender-avatar" aria-hidden="true">
                    {sender.name
                      .split(/[\s@.]+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((word) => word[0].toUpperCase())
                      .join("")}
                  </span>
                  <div>
                    <span className="mail-sender-label">Od</span>
                    <strong>{sender.name}</strong>
                    {sender.address && sender.address !== sender.name && (
                      <span className="mail-sender-address">
                        {sender.address}
                      </span>
                    )}
                    <small>
                      Komu: {recipient(selected)}
                      {real ? "" : " · ukázka"}
                      {received && ` · přijato ${received}`}
                    </small>
                    {customer && (
                      <Link
                        className="mail-customer"
                        href={customersHref(customer.id)}
                      >
                        Karta zákazníka ↗
                      </Link>
                    )}
                  </div>
                </div>
                <MailBody key={selected.id} body={selected.body} />
                <MailAttachments key={`files-${selected.id}`} mail={selected} />
              </article>
              {timeline.after.length > 0 && (
                <section aria-label="Další zprávy v konverzaci">
                  <p className="mail-thread-label">Pokračování konverzace</p>
                  <ThreadEntries
                    entries={timeline.after}
                    onOpen={(id) => navigate(id)}
                  />
                </section>
              )}
              <section
                className="card reply-card"
                aria-labelledby="reply-title"
              >
                <div className="reply-heading">
                  <div>
                    <div className="eyebrow">ODPOVĚĎ ZÁKAZNÍKOVI</div>
                    <h2 id="reply-title">Návrh odpovědi</h2>
                  </div>
                  {!real && (
                    <span className="reply-demo-tag">✦ Ukázkový návrh</span>
                  )}
                </div>
                <p className="reply-description" id="draft-help">
                  {live
                    ? "Text před odesláním zkontrolujte. Odešle se z vaší schránky až po potvrzení."
                    : real
                      ? "Schránka teď není připojená, proto odsud odpověď neodejde. Text si můžete připravit."
                      : "Text před schválením zkontrolujte. Žádný skutečný e-mail nebude odeslán."}
                </p>
                <label className="sr-only" htmlFor="draft">
                  Návrh odpovědi
                </label>
                <textarea
                  readOnly={repository.readOnly || liveSent}
                  id="draft"
                  aria-describedby="draft-help"
                  rows={7}
                  value={draft}
                  onChange={(event) =>
                    typeDraft(selected.id, event.target.value)
                  }
                />
                {suggestion?.id === selected.id && (
                  <div className="ai-suggestion">
                    <h3>Návrh AI ke kontrole</h3>
                    <small>
                      {ai.status?.mode === "hosted"
                        ? "Zkontrolujte ho podle poptávky, hlavně ceny a termíny."
                        : "Z výchozí fiktivní zprávy. Zkontrolujte shodu s poptávkou."}
                    </small>
                    <p>{suggestion.text}</p>
                    <div className="actions">
                      <Button
                        onClick={async () => {
                          if (await changeDraft(selected.id, suggestion.text))
                            setSuggestion(null);
                        }}
                      >
                        Použít návrh
                      </Button>
                      <Button onClick={() => setSuggestion(null)}>
                        Zahodit
                      </Button>
                    </div>
                  </div>
                )}
                <div className="reply-actions">
                  {live ? (
                    <SendReply
                      key={selected.id}
                      mailId={selected.id}
                      draft={draft}
                      dirty={unsaved[selected.id] !== undefined}
                      onResult={(result) => {
                        setError(result.error ?? "");
                        setNotice(result.notice ?? "");
                      }}
                    />
                  ) : real ? (
                    <Link className="button" href="/settings/mail">
                      Připojit schránku ↗
                    </Link>
                  ) : (
                    <Button
                      primary
                      disabled={
                        pending ||
                        !draft.trim() ||
                        approved ||
                        !!repository.error ||
                        repository.readOnly
                      }
                      onClick={approve}
                    >
                      {approved
                        ? "Odpověď schválena (demo)"
                        : "Schválit odpověď (demo)"}
                    </Button>
                  )}
                  <Button
                    disabled={
                      pending || !!repository.error || repository.readOnly
                    }
                    onClick={openQuote}
                  >
                    {existing ? "Otevřít kalkulaci" : "Vytvořit kalkulaci"}{" "}
                    <span aria-hidden="true">↗</span>
                  </Button>
                </div>
                <div className="reply-bottom">
                  <small>
                    {unsaved[selected.id] !== undefined
                      ? "Návrh zatím není uložen."
                      : repository.cloud
                        ? "Uloženo v pracovním prostoru."
                        : "Ukládá se pouze v tomto prohlížeči."}
                  </small>
                  {ai.status?.enabled ? (
                    <Button disabled={ai.pending} onClick={requestSuggestion}>
                      {ai.pending ? "Připravuji návrh…" : "Navrhnout přes AI"}
                    </Button>
                  ) : (
                    <Link href="/settings/ai">Připojení AI</Link>
                  )}
                </div>
                {(error || ai.error) && (
                  <p className="inbox-feedback error" role="alert">
                    {error || ai.error}
                  </p>
                )}
                {notice && (
                  <p className="inbox-feedback" role="status">
                    {notice}
                  </p>
                )}
              </section>
              <div className="mail-workflow-note">
                <span aria-hidden="true">↗</span>
                <p>
                  {existing
                    ? `Propojeno s kalkulací ${existing.id}.`
                    : "Z poptávky připravíte kalkulaci a po jejím potvrzení zakázku."}{" "}
                  Nabídky, nákup i doručení zůstávají propojené.
                </p>
              </div>
            </>
          ) : (
            <div className="card inbox-empty">
              <Icon index={1} />
              <h2>
                {requested ? "Zpráva není dostupná" : "Schránka je prázdná"}
              </h2>
              <p>
                {requested
                  ? "Zpráva neodpovídá aktuálnímu výběru. Vraťte se na seznam."
                  : ownCompany
                    ? "Připojte firemní schránku a zprávy se tu objeví samy."
                    : "V této ukázkové schránce nejsou žádné zprávy."}
              </p>
              {!requested && ownCompany && !realMail && (
                <Link className="button primary" href="/settings/mail">
                  Připojit schránku ↗
                </Link>
              )}
              {requested && (
                <Button onClick={() => navigate(undefined, "", false)}>
                  Zobrazit všechny zprávy
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const arrived = (mail: { receivedAt?: unknown }) =>
  typeof mail.receivedAt === "string" ? Date.parse(mail.receivedAt) || 0 : 0;
/** Newest received first; messages without a time keep their stored order (newest last). */
function newestFirst<T extends object>(mails: T[]) {
  return mails
    .map((mail, index) => ({ mail, index }))
    .sort(
      (a, b) =>
        arrived(b.mail as { receivedAt?: unknown }) -
          arrived(a.mail as { receivedAt?: unknown }) || b.index - a.index,
    )
    .map(({ mail }) => mail);
}
