"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { setConversationHandled } from "@/domain/conversations";
import {
  isRealMail,
  markMailRead,
  mailPriorities,
  priorityLabels,
  setMailInquiry,
  setMailPriority,
  type MailFilters,
  type MailPriority,
} from "@/domain/mail-flags";

type Mail = DemoState["mails"][number];

const filterGroups = [
  {
    key: "priority",
    title: "Priorita",
    options: [
      ["all", "Vše"],
      ...mailPriorities.map((value) => [value, priorityLabels[value]]),
      ["none", "Bez priority"],
    ],
  },
  {
    key: "read",
    title: "Přečtení",
    options: [
      ["all", "Vše"],
      ["unread", "Nepřečtené"],
      ["read", "Přečtené"],
    ],
  },
  {
    key: "handled",
    title: "Vyřízení",
    options: [
      ["all", "Vše"],
      ["open", "Nevyřízené"],
      ["done", "Vyřízené"],
    ],
  },
  {
    key: "inquiry",
    title: "Poptávka",
    options: [
      ["all", "Vše"],
      ["yes", "Poptávky"],
      ["no", "Bez poptávek"],
    ],
  },
] as const;

/** Search box plus one "Filtr" button that opens the filter options (Outlook-style). */
export function MailFiltersBar({
  filters,
  onChange,
}: {
  filters: MailFilters;
  onChange(filters: MailFilters): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // A click anywhere else closes the filter options.
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const count = filterGroups.filter(
    ({ key }) => filters[key] && filters[key] !== "all",
  ).length;
  return (
    <div className="mail-filters" ref={box}>
      <input
        type="search"
        className="mail-search"
        aria-label="Hledat podle předmětu nebo odesílatele"
        placeholder="Hledat v e-mailech…"
        value={filters.search ?? ""}
        onChange={(event) =>
          onChange({ ...filters, search: event.target.value })
        }
      />
      <button
        type="button"
        className={`mail-filter-button${count || open ? " active" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        aria-label={count ? `Filtr, aktivní: ${count}` : "Filtr"}
      >
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" />
        </svg>
        Filtr
        {count > 0 && <span className="mail-filter-count">{count}</span>}
      </button>
      {open && (
        <div
          className="mail-filter-panel"
          role="group"
          aria-label="Filtry zpráv"
        >
          {filterGroups.map((group) => (
            <div
              key={group.key}
              className="mail-filter-group"
              role="group"
              aria-label={`Filtr: ${group.title}`}
            >
              <span>{group.title}</span>
              <div>
                {group.options.map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className="mail-filter-chip"
                    aria-pressed={(filters[group.key] ?? "all") === value}
                    onClick={() => onChange({ ...filters, [group.key]: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {count > 0 && (
            <button
              type="button"
              className="mail-filter-reset"
              onClick={() =>
                onChange({
                  ...filters,
                  priority: "all",
                  read: "all",
                  handled: "all",
                  inquiry: "all",
                })
              }
            >
              Zrušit filtry
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Actions for every selected message at once. Marks are one save; delete is one request. */
export function MailBulkBar({
  selected,
  onClear,
  onDeleteStart,
  onResult,
}: {
  selected: Mail[];
  onClear(): void;
  onDeleteStart(ids: string[]): void;
  onResult(result: { error?: string; notice?: string }): void;
}) {
  const repository = useDemoRepository();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const ids = selected.map((mail) => mail.id);
  const disabled = pending || repository.readOnly || !!repository.error;
  const realOnly = selected.length > 0 && selected.every(isRealMail);
  const mark = async (change: (state: DemoState, id: string) => DemoState) => {
    setPending(true);
    const result = await repository.update((state) =>
      ids
        .filter((id) => state.mails.some((mail) => mail.id === id))
        .reduce(change, state),
    );
    setPending(false);
    onResult({ error: result.error ?? "" });
  };
  const remove = async (trash: boolean) => {
    dialog.current?.close();
    onDeleteStart(ids);
    setPending(true);
    const result = await repository.executeMail({
      kind: "mail-delete-many",
      mailIds: ids,
      trash,
    });
    setPending(false);
    if (result.error) return onResult({ error: result.error });
    onClear();
    onResult({
      notice: trash
        ? `Smazáno ${ids.length} zpráv z aplikace a přesunuto do koše.`
        : `Smazáno ${ids.length} zpráv z aplikace. Ve schránce zůstaly.`,
    });
  };
  return (
    <div className="mail-bulk-bar" role="toolbar" aria-label="Hromadné akce">
      <strong>Vybráno {selected.length}</strong>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void mark((state, id) => markMailRead(state, id, true))}
      >
        Přečteno
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void mark((state, id) => markMailRead(state, id, false))}
      >
        Nepřečteno
      </button>
      <button
        type="button"
        disabled={disabled}
        title="Vyřízeno bez odpovědi, i s celou konverzací"
        onClick={() =>
          void mark((state, id) => setConversationHandled(state, id, true))
        }
      >
        Vyřízeno
      </button>
      <select
        aria-label="Nastavit prioritu"
        disabled={disabled}
        value=""
        onChange={(event) => {
          const value = event.target.value as MailPriority | "none";
          void mark((state, id) =>
            setMailPriority(state, id, value === "none" ? null : value),
          );
        }}
      >
        <option value="" disabled>
          Priorita…
        </option>
        {mailPriorities.map((value) => (
          <option key={value} value={value}>
            {priorityLabels[value]}
          </option>
        ))}
        <option value="none">Zrušit prioritu</option>
      </select>
      <button
        type="button"
        disabled={disabled}
        onClick={() =>
          void mark((state, id) => setMailInquiry(state, id, true))
        }
      >
        Je poptávka
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() =>
          void mark((state, id) => setMailInquiry(state, id, false))
        }
      >
        Není poptávka
      </button>
      {repository.cloud && (
        <button
          type="button"
          className="danger"
          disabled={disabled || !realOnly}
          title={realOnly ? undefined : "Smazat lze jen e-maily ze schránky."}
          onClick={() => dialog.current?.showModal()}
        >
          Smazat…
        </button>
      )}
      <button type="button" className="mail-bulk-clear" onClick={onClear}>
        Zrušit výběr
      </button>
      <dialog
        ref={dialog}
        className="mail-send-dialog"
        aria-labelledby="mail-bulk-delete-title"
      >
        <h2 id="mail-bulk-delete-title">Smazat {selected.length} zpráv?</h2>
        <p>
          Smazané e-maily se už znovu nenačtou. Ze schránky je můžete přesunout
          do koše, odkud je lze ještě obnovit.
        </p>
        <div className="actions">
          <Button onClick={() => dialog.current?.close()}>Zrušit</Button>
          <Button onClick={() => void remove(false)}>
            Smazat jen z aplikace
          </Button>
          <Button primary onClick={() => void remove(true)}>
            Smazat i ze schránky (do koše)
          </Button>
        </div>
      </dialog>
    </div>
  );
}
