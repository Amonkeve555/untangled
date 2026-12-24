"use client";
import { useState, type FormEvent } from "react";
import { Button, Card } from "@/components/ui";
import { getProducts } from "@/demo/case-adapter";
import { useDemoRepository } from "@/demo/repository";
import {
  isQuotationProduct,
  productSignature,
  serviceUnits,
} from "@/domain/catalog";
import { formatMoney } from "@/domain/totals";

type Unit = (typeof serviceUnits)[number];
type Draft = {
  /** Empty for a new item. */
  id: string;
  expected: string;
  requestId: string;
  name: string;
  unit: Unit;
  cost: string;
  price: string;
};
const unitNames: Record<Unit, string> = {
  hod: "hodina",
  den: "den",
  km: "kilometr",
  ks: "kus nebo úkon",
  m: "metr",
  "m²": "metr čtvereční",
  "m³": "metr krychlový",
};
const suggestions: [string, Unit][] = [
  ["Montáž", "hod"],
  ["Doprava", "km"],
  ["Zaměření", "ks"],
];
const blank = (name = "", unit: Unit = "hod"): Draft => ({
  id: "",
  expected: "",
  requestId: crypto.randomUUID(),
  name,
  unit,
  cost: "",
  price: "",
});
const text = (value: number) => String(value).replace(".", ",");

/** Price list of work, transport and other services; they have no stock and no supplier. */
export function Services() {
  const repository = useDemoRepository();
  const { state } = repository;
  const [draft, setDraft] = useState<Draft | null>(null),
    [removing, setRemoving] = useState<string | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const services = getProducts(state).filter((product) => product.service);
  const blocked = pending || repository.readOnly || !!repository.error;
  const save = async (
    command: Parameters<typeof repository.executeCatalog>[0],
    done: string,
  ) => {
    setPending(true);
    setError("");
    setNotice("");
    const result = await repository.executeCatalog(command);
    setPending(false);
    setError(result.error ?? "");
    if (result.error) return;
    setDraft(null);
    setRemoving(null);
    setNotice(done);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const { name, unit, cost, price } = draft;
    const fields = { name, unit, cost: cost.trim() || "0", price };
    void save(
      draft.id
        ? {
            kind: "catalog-edit-service",
            productId: draft.id,
            expected: draft.expected,
            ...fields,
          }
        : {
            kind: "catalog-add-service",
            requestId: draft.requestId,
            ...fields,
          },
      `${name.trim()} je v ceníku.`,
    );
  };
  // A changed new item is another request, so a retry never mixes two of them.
  const change = (next: Partial<Draft>) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          ...next,
          requestId: crypto.randomUUID(),
        },
    );
  const quoted = !!draft?.id && isQuotationProduct(state, draft.id);
  return (
    <Card className="services-card" id="sluzby">
      <div className="inventory-list-heading">
        <div>
          <h3>Práce, doprava a služby</h3>
          <p className="inventory-muted">
            Ceník toho, co nemá zásobu. V kalkulaci ho vyberete stejně jako
            zboží.
          </p>
        </div>
        {!repository.readOnly && !draft && (
          <Button disabled={blocked} onClick={() => setDraft(blank())}>
            + Přidat práci nebo službu
          </Button>
        )}
      </div>
      {!services.length && !draft && !repository.readOnly && (
        <div className="services-suggestions">
          <span className="inventory-muted">Začněte třeba:</span>
          {suggestions.map(([name, unit]) => (
            <Button
              key={name}
              disabled={blocked}
              onClick={() => setDraft(blank(name, unit))}
            >
              {name} ({unit})
            </Button>
          ))}
        </div>
      )}
      {draft && (
        <form className="services-form" noValidate onSubmit={submit}>
          <label>
            Název
            <input
              autoFocus
              required
              maxLength={200}
              value={draft.name}
              disabled={blocked || quoted}
              placeholder="Třeba Montáž"
              onChange={(event) => change({ name: event.target.value })}
            />
          </label>
          <label>
            Za co se počítá
            <select
              value={draft.unit}
              disabled={blocked || quoted}
              onChange={(event) => change({ unit: event.target.value as Unit })}
            >
              {serviceUnits.map((unit) => (
                <option key={unit} value={unit}>
                  {unitNames[unit]} ({unit})
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["price", "Cena pro zákazníka (Kč)"],
              ["cost", "Vaše náklady (Kč), nepovinné"],
            ] as const
          ).map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                inputMode="decimal"
                required={field === "price"}
                maxLength={30}
                value={draft[field]}
                disabled={blocked}
                onChange={(event) => change({ [field]: event.target.value })}
              />
            </label>
          ))}
          {quoted && (
            <p className="inventory-muted services-wide">
              Název a jednotku používají nabídky, změnit jde jen cena. Už
              založené kalkulace si drží svou.
            </p>
          )}
          <div className="services-actions services-wide">
            <Button
              primary
              type="submit"
              disabled={blocked || !draft.name.trim() || !draft.price.trim()}
            >
              {pending ? "Ukládám…" : "Uložit"}
            </Button>
            <Button disabled={pending} onClick={() => setDraft(null)}>
              Zrušit
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p className="inventory-error" role="alert">
          {error}
        </p>
      )}
      <p className="inventory-notice services-notice" role="status">
        {notice}
      </p>
      {services.length > 0 && (
        <ul className="services-list" aria-label="Ceník práce a služeb">
          {services.map((service) => {
            const used = isQuotationProduct(state, service.id);
            return (
              <li key={service.id}>
                <span>
                  <strong>{service.name}</strong>
                  <small>
                    {formatMoney(service.price)} / {service.unit}
                    {service.cost > 0 &&
                      ` · náklady ${formatMoney(service.cost)}`}
                  </small>
                </span>
                {/* The sample company's transport belongs to its fixed samples. */}
                {!repository.readOnly && service.legacyIndex < 0 && (
                  <span className="services-actions">
                    {removing === service.id ? (
                      <>
                        <Button
                          disabled={blocked}
                          onClick={() =>
                            void save(
                              {
                                kind: "catalog-delete-product",
                                productId: service.id,
                                expected: productSignature(state, service),
                              },
                              `${service.name} v ceníku už není.`,
                            )
                          }
                        >
                          Opravdu smazat
                        </Button>
                        <Button onClick={() => setRemoving(null)}>
                          Nechat
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          disabled={blocked}
                          aria-label={`Upravit ${service.name}`}
                          onClick={() => {
                            setNotice("");
                            setDraft({
                              ...blank(service.name, service.unit as Unit),
                              id: service.id,
                              expected: productSignature(state, service),
                              cost: text(service.cost),
                              price: text(service.price),
                            });
                          }}
                        >
                          Upravit
                        </Button>
                        {!used && (
                          <Button
                            disabled={blocked}
                            aria-label={`Smazat ${service.name}`}
                            onClick={() => setRemoving(service.id)}
                          >
                            Smazat
                          </Button>
                        )}
                      </>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
