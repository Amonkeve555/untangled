"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import {
  catalogUnits,
  contactsSignature,
  isQuotationProduct,
  productBlockers,
  productSignature,
  supplierBlockers,
  supplierSignature,
  type CatalogCommand,
  type ContactInput,
  type SupplierContact,
} from "@/domain/catalog";
import { supplierRows } from "@/domain/suppliers";
import { getProducts } from "@/demo/case-adapter";

type Repository = ReturnType<typeof useDemoRepository>;
type DraftContact = ContactInput & { key: string };
const blankContact = (): DraftContact => ({
  key: crypto.randomUUID(),
  name: "",
  role: "",
  phone: "",
  email: "",
});
const contactFields = [
  ["name", "Jméno", "name", "Např. Jan Novák"],
  ["role", "Funkce", "organization-title", "Např. obchod"],
  ["phone", "Telefon", "tel", "+420 …"],
  ["email", "E-mail", "email", "jmeno@firma.cz"],
] as const;

/** Repeatable contact rows; a row without any text is ignored on save. */
export function ContactsEditor({
  contacts,
  onChange,
  idPrefix,
}: {
  contacts: DraftContact[];
  onChange(next: DraftContact[]): void;
  idPrefix: string;
}) {
  return (
    <fieldset className="catalog-contacts catalog-wide">
      <legend>Kontaktní osoby</legend>
      {contacts.map((contact, index) => (
        <div
          className="catalog-contact"
          key={contact.key}
          role="group"
          aria-label={`Kontakt ${index + 1}`}
        >
          {contactFields.map(([field, label, autoComplete, hint]) => (
            <label key={field}>
              {label}
              <input
                id={`${idPrefix}-${field}-${index}`}
                type={
                  field === "email"
                    ? "email"
                    : field === "phone"
                      ? "tel"
                      : "text"
                }
                autoComplete={autoComplete}
                maxLength={
                  field === "email" ? 320 : field === "role" ? 100 : 200
                }
                value={contact[field]}
                placeholder={hint}
                onChange={(event) =>
                  onChange(
                    contacts.map((item) =>
                      item.key === contact.key
                        ? { ...item, [field]: event.target.value }
                        : item,
                    ),
                  )
                }
              />
            </label>
          ))}
          <Button
            className="catalog-contact-remove"
            aria-label={`Odebrat kontakt ${index + 1}`}
            onClick={() =>
              onChange(contacts.filter((item) => item.key !== contact.key))
            }
          >
            Odebrat
          </Button>
        </div>
      ))}
      {contacts.length < 20 && (
        <Button onClick={() => onChange([...contacts, blankContact()])}>
          + Přidat kontakt
        </Button>
      )}
    </fieldset>
  );
}
const filled = (contacts: DraftContact[]) =>
  contacts
    .filter((c) => [c.name, c.role, c.phone, c.email].some((v) => v.trim()))
    .map(({ key: _key, ...c }) => {
      void _key;
      return {
        ...c,
        name: c.name.trim(),
        role: c.role.trim(),
        phone: c.phone.trim(),
        email: c.email.trim(),
      };
    });
const contactError = (contacts: DraftContact[]) =>
  filled(contacts).some((c) => !c.name)
    ? "U každého kontaktu vyplňte jméno."
    : "";

/** Shared shell: request-bound IDs survive failed retries, drafts survive errors. */
function useCatalogSubmit(repository: Repository) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef<string | null>(null);
  return {
    pending,
    error,
    reset: () => {
      requestId.current = null;
    },
    async submit(build: (requestId: string) => CatalogCommand) {
      if (pending) return false;
      setPending(true);
      setError("");
      requestId.current ??= crypto.randomUUID();
      try {
        const result = await repository.executeCatalog(
          build(requestId.current),
        );
        if (result.error) {
          setError(result.error);
          return false;
        }
        requestId.current = null;
        return true;
      } finally {
        setPending(false);
      }
    },
  };
}

function FormCard({
  eyebrow,
  title,
  open,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  open: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  return (
    <Card className="purchase-form catalog-form" hidden={!open}>
      <div className="purchase-heading">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h3>{title}</h3>
        </div>
        <Button onClick={onClose}>Zavřít formulář</Button>
      </div>
      {children}
    </Card>
  );
}

export function AddSupplierForm({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose(): void;
  onAdded(name: string): void;
}) {
  const repository = useDemoRepository();
  const action = useCatalogSubmit(repository);
  const [name, setName] = useState("");
  const [focus, setFocus] = useState("");
  const [description, setDescription] = useState("");
  const [contacts, setContacts] = useState<DraftContact[]>(() => [
    blankContact(),
  ]);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);
  const blocked = repository.readOnly || action.pending;
  return (
    <FormCard
      eyebrow="NOVÝ ZÁZNAM"
      title="Přidat dodavatele"
      open={open}
      onClose={onClose}
    >
      <p className="purchase-muted">
        Dodavatel se uloží do adresáře firmy a nic se mu neposílá. Kontakty
        půjdou později upravit, název a popis zatím ne.
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const added = name.trim();
          const ok = await action.submit((requestId) => ({
            kind: "catalog-add-supplier",
            requestId,
            name,
            focus,
            description,
            contacts: filled(contacts).map(({ id: _id, ...c }) => {
              void _id;
              return c;
            }),
          }));
          if (ok) {
            setName("");
            setFocus("");
            setDescription("");
            setContacts([blankContact()]);
            onAdded(added);
          }
        }}
      >
        <fieldset disabled={blocked}>
          <label>
            Název dodavatele
            <input
              ref={first}
              required
              maxLength={200}
              value={name}
              onChange={(event) => {
                action.reset();
                setName(event.target.value);
              }}
              placeholder="Například Pila Novák"
            />
          </label>
          <label>
            Zaměření
            <input
              maxLength={200}
              value={focus}
              onChange={(event) => {
                action.reset();
                setFocus(event.target.value);
              }}
              placeholder="Například Řezivo"
            />
          </label>
          <label className="catalog-wide">
            Sortiment / poznámka
            <input
              maxLength={1000}
              value={description}
              onChange={(event) => {
                action.reset();
                setDescription(event.target.value);
              }}
              placeholder="Co od dodavatele odebíráte"
            />
          </label>
          <ContactsEditor
            idPrefix="new-supplier-contact"
            contacts={contacts}
            onChange={(next) => {
              action.reset();
              setContacts(next);
            }}
          />
          <div className="purchase-form-action">
            {contactError(contacts) && (
              <p className="purchase-muted">{contactError(contacts)}</p>
            )}
            <Button
              primary
              type="submit"
              disabled={blocked || !name.trim() || !!contactError(contacts)}
            >
              {action.pending ? "Ukládání…" : "Uložit dodavatele"}
            </Button>
          </div>
        </fieldset>
      </form>
      {repository.readOnly && (
        <p className="purchase-muted">Máte přístup pouze pro čtení.</p>
      )}
      {action.error && (
        <p className="inventory-error" role="alert">
          {action.error}
        </p>
      )}
    </FormCard>
  );
}

const decimalText = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value).replace(".", ",");

/** Adds a stocked item, or with productId edits an existing one after review of its current version. */
export function AddProductForm({
  open,
  onClose,
  onAdded,
  productId,
}: {
  open: boolean;
  onClose(): void;
  onAdded(name: string): void;
  productId?: string;
}) {
  const repository = useDemoRepository();
  const action = useCatalogSubmit(repository);
  const suppliers = supplierRows(repository.state);
  const existing = productId
    ? getProducts(repository.state).find((p) => p.id === productId)
    : undefined;
  const stock =
    existing && existing.stock !== null
      ? repository.state.stock[existing.stock]
      : null;
  const locked =
    !!existing && isQuotationProduct(repository.state, existing.id);
  const untracked = !!existing && !stock;
  const [expected] = useState(() =>
    existing ? productSignature(repository.state, existing) : "",
  );
  const [name, setName] = useState(existing?.name ?? "");
  const [unit, setUnit] = useState<(typeof catalogUnits)[number]>(
    (existing?.unit as (typeof catalogUnits)[number]) ?? "ks",
  );
  const [supplierId, setSupplierId] = useState(
    existing?.supplierId ??
      suppliers.find((s) => s.name === existing?.supplier)?.id ??
      "",
  );
  const [quantity, setQuantity] = useState(
    untracked ? "0" : decimalText(stock?.qty),
  );
  const [minimum, setMinimum] = useState(
    untracked ? "0" : decimalText(stock?.min) || "0",
  );
  const [cost, setCost] = useState(decimalText(existing?.cost));
  const [price, setPrice] = useState(decimalText(existing?.price));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);
  const blocked = repository.readOnly || action.pending;
  const edit =
    (set: (value: string) => void) =>
    (event: { target: { value: string } }) => {
      action.reset();
      set(event.target.value);
    };
  const numberField = (
    label: string,
    value: string,
    set: (value: string) => void,
    hint: string,
  ) => (
    <label>
      {label}
      <input
        required
        inputMode="decimal"
        maxLength={30}
        pattern="\d{1,12}([.,]\d{1,4})?"
        title="Nezáporné číslo, nejvýše 4 desetinná místa"
        value={value}
        onChange={edit(set)}
        placeholder={hint}
      />
    </label>
  );
  return (
    <FormCard
      eyebrow={existing ? "ÚPRAVA POLOŽKY" : "NOVÁ POLOŽKA"}
      title={existing ? `Upravit ${existing.name}` : "Přidat zboží na sklad"}
      open={open}
      onClose={onClose}
    >
      <p className="purchase-muted">
        {existing
          ? "Stav zásoby přepíšete na zadanou hodnotu. Nejde o příjemku ani skladový pohyb."
          : "Zadáte počáteční stav zásoby. Jde o evidovaný stav, ne o příjemku ani objednávku. Položku pak můžete rovnou vložit do kalkulace nabídky. Práci a dopravu přidáte níž v ceníku služeb."}
        {locked && " Název a jednotku používají nabídky, proto je nelze měnit."}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const added = name.trim();
          const fields = {
            name,
            unit,
            supplierId: supplierId || null,
            quantity,
            minimum,
            cost,
            price: price.trim() ? price : "0",
          };
          const ok = await action.submit((requestId) =>
            existing
              ? {
                  kind: "catalog-edit-product",
                  productId: existing.id,
                  expected,
                  ...fields,
                }
              : { kind: "catalog-add-product", requestId, ...fields },
          );
          if (ok && existing) onAdded(added);
          else if (ok) {
            setName("");
            setQuantity("");
            setMinimum("0");
            setCost("");
            setPrice("");
            onAdded(added);
          }
        }}
      >
        <fieldset disabled={blocked}>
          <label className="catalog-wide">
            Název zboží
            <input
              ref={first}
              required
              readOnly={locked}
              maxLength={200}
              value={name}
              onChange={edit(setName)}
              placeholder="Například Hranol smrk 100 × 100"
            />
          </label>
          <label>
            Jednotka
            <select
              value={unit}
              disabled={locked}
              onChange={(event) => {
                action.reset();
                setUnit(event.target.value as typeof unit);
              }}
            >
              {[...new Set([...catalogUnits, unit])].map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            Dodavatel
            <select value={supplierId} onChange={edit(setSupplierId)}>
              <option value="">Bez dodavatele</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </label>
          {!untracked &&
            numberField("Množství skladem", quantity, setQuantity, "Např. 25")}
          {!untracked &&
            numberField("Minimální zásoba", minimum, setMinimum, "Např. 10")}
          {numberField("Nákupní cena za jednotku (Kč)", cost, setCost, "0")}
          <label>
            Prodejní cena za jednotku (Kč)
            <input
              inputMode="decimal"
              maxLength={30}
              pattern="\d{1,12}([.,]\d{1,4})?"
              title="Nezáporné číslo, nejvýše 4 desetinná místa"
              value={price}
              onChange={edit(setPrice)}
              placeholder="Nepovinné"
            />
          </label>
          <div className="purchase-form-action">
            <Button
              primary
              type="submit"
              disabled={
                blocked || !name.trim() || !quantity.trim() || !cost.trim()
              }
            >
              {action.pending
                ? "Ukládání…"
                : existing
                  ? "Uložit změny"
                  : "Uložit zboží"}
            </Button>
          </div>
        </fieldset>
      </form>
      {repository.readOnly && (
        <p className="purchase-muted">Máte přístup pouze pro čtení.</p>
      )}
      {action.error && (
        <p className="inventory-error" role="alert">
          {action.error}
        </p>
      )}
    </FormCard>
  );
}

/** Supplier detail: read contacts, or replace the list after review of the current version. */
export function SupplierContacts({
  supplierId,
  contacts,
}: {
  supplierId: string;
  contacts: SupplierContact[];
}) {
  const repository = useDemoRepository();
  const action = useCatalogSubmit(repository);
  const [draft, setDraft] = useState<DraftContact[] | null>(null);
  const [expected, setExpected] = useState("");
  const [notice, setNotice] = useState("");
  const blocked = repository.readOnly || action.pending;
  if (!draft)
    return (
      <div className="catalog-contact-list">
        {contacts.length ? (
          <ul>
            {contacts.map((contact) => (
              <li key={contact.id}>
                <strong>{contact.name}</strong>
                {contact.role && <small> · {contact.role}</small>}
                {contact.phone && (
                  <a href={`tel:${contact.phone.replace(/[^+0-9]/g, "")}`}>
                    {contact.phone}
                  </a>
                )}
                {contact.email && (
                  <a href={`mailto:${contact.email}`}>{contact.email}</a>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="settings-muted">Zatím bez kontaktů.</p>
        )}
        {notice && (
          <p className="inventory-notice" role="status">
            {notice}
          </p>
        )}
        {!repository.readOnly && (
          <Button
            onClick={() => {
              setNotice("");
              setExpected(contactsSignature(contacts));
              setDraft(
                contacts.length
                  ? contacts.map((c) => ({
                      key: c.id,
                      id: c.id,
                      name: c.name,
                      role: c.role ?? "",
                      phone: c.phone ?? "",
                      email: c.email ?? "",
                    }))
                  : [blankContact()],
              );
            }}
          >
            {contacts.length ? "Upravit kontakty" : "+ Přidat kontakt"}
          </Button>
        )}
      </div>
    );
  return (
    <form
      className="purchase-form catalog-form catalog-contact-form"
      onSubmit={async (event) => {
        event.preventDefault();
        const ok = await action.submit((requestId) => ({
          kind: "catalog-set-supplier-contacts",
          requestId,
          supplierId,
          expected,
          contacts: filled(draft),
        }));
        if (ok) {
          setDraft(null);
          setNotice("Kontakty jsou uložené.");
        }
      }}
    >
      <fieldset disabled={blocked}>
        <ContactsEditor
          idPrefix={`contact-${supplierId}`}
          contacts={draft}
          onChange={(next) => {
            action.reset();
            setDraft(next);
          }}
        />
        <div className="purchase-form-action">
          {contactError(draft) && (
            <p className="purchase-muted">{contactError(draft)}</p>
          )}
          <Button primary type="submit" disabled={!!contactError(draft)}>
            {action.pending ? "Ukládání…" : "Uložit kontakty"}
          </Button>{" "}
          <Button onClick={() => setDraft(null)}>Zrušit</Button>
        </div>
      </fieldset>
      {action.error && (
        <p className="inventory-error" role="alert">
          {action.error}
        </p>
      )}
    </form>
  );
}

/** Two-step delete: the second button names the consequences before anything is saved. */
function DeleteControl({
  label,
  consequence,
  blocked,
  onConfirm,
}: {
  label: string;
  consequence: string;
  blocked: string;
  onConfirm(): Promise<boolean>;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  if (blocked) return <p className="settings-muted">{blocked}</p>;
  if (!asking)
    return (
      <Button className="catalog-danger" onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  return (
    <div
      className="catalog-confirm"
      role="group"
      aria-label="Potvrzení smazání"
    >
      <p>{consequence}</p>
      <Button
        className="catalog-danger"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          try {
            if (!(await onConfirm())) setAsking(true);
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? "Mazání…" : "Opravdu smazat"}
      </Button>{" "}
      <Button disabled={pending} onClick={() => setAsking(false)}>
        Zrušit
      </Button>
    </div>
  );
}

/** Supplier detail actions: edit own fields or delete, both bound to the reviewed version. */
export function SupplierActions({
  supplierId,
  onDeleted,
}: {
  supplierId: string;
  onDeleted(name: string): void;
}) {
  const repository = useDemoRepository();
  const action = useCatalogSubmit(repository);
  const supplier = repository.state.suppliers?.find((s) => s.id === supplierId);
  const row = supplierRows(repository.state).find((s) => s.id === supplierId);
  const [draft, setDraft] = useState<{
    expected: string;
    name: string;
    focus: string;
    description: string;
  } | null>(null);
  const [notice, setNotice] = useState("");
  if (repository.readOnly || !row) return null;
  const current = supplier ?? {
    id: row.id,
    name: row.name,
    focus: row.focus,
    description: row.description,
  };
  const approved = supplierBlockers(repository.state, current).length;
  if (draft)
    return (
      <form
        className="purchase-form catalog-form catalog-contact-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await action.submit(() => ({
            kind: "catalog-edit-supplier",
            supplierId,
            ...draft,
          }));
          if (ok) {
            setDraft(null);
            setNotice("Údaje dodavatele jsou uložené.");
          }
        }}
      >
        <fieldset disabled={action.pending}>
          {(
            [
              ["name", "Název dodavatele", 200],
              ["focus", "Zaměření", 200],
              ["description", "Sortiment / poznámka", 1000],
            ] as const
          ).map(([field, label, max]) => (
            <label key={field}>
              {label}
              <input
                required={field === "name"}
                maxLength={max}
                readOnly={field === "name" && approved > 0}
                value={draft[field]}
                onChange={(event) => {
                  action.reset();
                  setDraft({ ...draft, [field]: event.target.value });
                }}
              />
            </label>
          ))}
          {approved > 0 && (
            <p className="purchase-muted">
              Název nelze změnit, dodavatel má schválené nákupy.
            </p>
          )}
          <div className="purchase-form-action">
            <Button primary type="submit" disabled={!draft.name.trim()}>
              {action.pending ? "Ukládání…" : "Uložit údaje"}
            </Button>{" "}
            <Button onClick={() => setDraft(null)}>Zrušit</Button>
          </div>
        </fieldset>
        {action.error && (
          <p className="inventory-error" role="alert">
            {action.error}
          </p>
        )}
      </form>
    );
  return (
    <div className="catalog-actions">
      {notice && (
        <p className="inventory-notice" role="status">
          {notice}
        </p>
      )}
      <Button
        onClick={() => {
          setNotice("");
          setDraft({
            expected: supplierSignature(current),
            name: current.name,
            focus: current.focus,
            description: current.description,
          });
        }}
      >
        Upravit údaje
      </Button>
      <DeleteControl
        label="Smazat dodavatele"
        blocked={
          approved ? "Dodavatele nelze smazat, má schválené nákupy." : ""
        }
        consequence={`Smazat ${current.name}? Jeho zboží zůstane bez dodavatele${
          row.purchases.length
            ? " a nepotvrzené nákupy si ponechají jen jeho název"
            : ""
        }. Smažou se i kontakty.`}
        onConfirm={async () => {
          const ok = await action.submit(() => ({
            kind: "catalog-delete-supplier",
            supplierId,
            expected: supplierSignature(current),
          }));
          if (ok) onDeleted(current.name);
          return ok;
        }}
      />
      {action.error && (
        <p className="inventory-error" role="alert">
          {action.error}
        </p>
      )}
    </div>
  );
}

/** Inventory detail actions: edit or delete a catalog item. */
export function ProductActions({
  productId,
  onDeleted,
}: {
  productId: string;
  onDeleted(name: string): void;
}) {
  const repository = useDemoRepository();
  const action = useCatalogSubmit(repository);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const product = getProducts(repository.state).find((p) => p.id === productId);
  if (repository.readOnly || !product || product.service) return null;
  const quoted = isQuotationProduct(repository.state, productId);
  const approved = productBlockers(repository.state, productId).length;
  const proposals = repository.state.purchases.filter(
    (p) => p.productId === productId,
  ).length;
  return (
    <div className="catalog-actions">
      {notice && (
        <p className="inventory-notice" role="status">
          {notice}
        </p>
      )}
      {editing ? (
        <AddProductForm
          key={productSignature(repository.state, product)}
          open
          productId={productId}
          onClose={() => setEditing(false)}
          onAdded={() => {
            setEditing(false);
            setNotice("Změny jsou uložené.");
          }}
        />
      ) : (
        <>
          <Button
            onClick={() => {
              setNotice("");
              setEditing(true);
            }}
          >
            Upravit položku
          </Button>
          {!quoted && (
            <DeleteControl
              label="Smazat položku"
              blocked={
                approved
                  ? "Položku nelze smazat, je ve schválených nákupech."
                  : ""
              }
              consequence={`Smazat ${product.name} i se stavem zásoby?${
                proposals
                  ? " Nepotvrzené nákupní návrhy si ponechají jen název."
                  : ""
              }`}
              onConfirm={async () => {
                const ok = await action.submit(() => ({
                  kind: "catalog-delete-product",
                  productId,
                  expected: productSignature(repository.state, product),
                }));
                if (ok) onDeleted(product.name);
                return ok;
              }}
            />
          )}
        </>
      )}
      {quoted && !editing && (
        <p className="settings-muted">
          Položku používají nabídky, proto ji nelze smazat.
        </p>
      )}
      {action.error && (
        <p className="inventory-error" role="alert">
          {action.error}
        </p>
      )}
    </div>
  );
}
