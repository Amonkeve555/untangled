"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DemoState } from "@/demo/schema";
import { Button, Card } from "@/components/ui";
import { getProducts } from "@/demo/case-adapter";
import { useCompanyLabel, useOwnCompany } from "@/demo/repository";
import {
  materialUnits,
  supplierNames,
  type ManualPurchaseCommand,
  type MaterialUnit,
} from "@/domain/purchasing";
export function PurchaseForm({
  state,
  open,
  blocked,
  onClose,
  onCreate,
}: {
  state: DemoState;
  open: boolean;
  blocked: boolean;
  onClose(): void;
  onCreate(command: ManualPurchaseCommand): Promise<boolean>;
}) {
  const ownCompany = useOwnCompany(),
    label = useCompanyLabel();
  const goods = getProducts(state).filter(
    (product) => !("service" in product && product.service),
  );
  const [chosen, setProductId] = useState<string | null>(null);
  // The first good is offered; a company without goods types the name itself.
  const productId = chosen ?? goods[0]?.id ?? "custom";
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<MaterialUnit>("ks");
  const suppliers = supplierNames(state);
  const [chosenSupplier, setSupplier] = useState<string>("");
  const supplier = suppliers.includes(chosenSupplier)
    ? chosenSupplier
    : (suppliers[0] ?? "");
  const requestId = useRef<string | null>(null);
  const first = useRef<HTMLSelectElement>(null);
  const product = goods.find((product) => product.id === productId);
  const dirty = !!name || !!amount;
  const change = () => {
    requestId.current = null;
  };
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!dirty) return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
  return (
    <Card className="purchase-form" hidden={!open}>
      <div className="purchase-heading">
        <div>
          <div className="eyebrow">RUČNÍ NÁVRH</div>
          <h3>Nový nákup</h3>
        </div>
        <Button onClick={onClose}>Zavřít formulář</Button>
      </div>
      <p className="purchase-muted">
        Připravíte pouze návrh. Schválení je samostatný krok a{" "}
        {ownCompany
          ? "dodavateli se nic neposílá, objednávku mu předáte sami."
          : "odeslání se jen simuluje."}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (blocked) return;
          requestId.current ??= crypto.randomUUID();
          const ok = await onCreate({
            kind: "purchase-create",
            requestId: requestId.current,
            productId: product?.id ?? null,
            name: product?.name ?? name,
            quantity: amount,
            unit: (product?.unit ?? unit) as MaterialUnit,
            supplier,
          });
          if (ok) {
            setAmount("");
            setName("");
            requestId.current = null;
          }
        }}
      >
        <fieldset disabled={blocked}>
          <label>
            Materiál
            <select
              ref={first}
              value={productId}
              onChange={(event) => {
                change();
                setProductId(event.target.value);
                const next = goods.find(
                  (product) => product.id === event.target.value,
                );
                if (next?.supplier) setSupplier(next.supplier);
              }}
            >
              {goods.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
              <option value="custom">Jiný materiál</option>
            </select>
          </label>
          {!product && (
            <label>
              Název materiálu
              <input
                maxLength={200}
                required
                value={name}
                onChange={(event) => {
                  change();
                  setName(event.target.value);
                }}
              />
            </label>
          )}
          <label>
            Množství
            <input
              inputMode="decimal"
              maxLength={30}
              required
              value={amount}
              onChange={(event) => {
                change();
                setAmount(event.target.value);
              }}
              placeholder="Například 12,5"
            />
          </label>
          <label>
            Jednotka
            <select
              value={product?.unit ?? unit}
              disabled={!!product}
              onChange={(event) => {
                change();
                setUnit(event.target.value as typeof unit);
              }}
            >
              {materialUnits.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            Dodavatel
            <select
              value={supplier}
              onChange={(event) => {
                change();
                setSupplier(event.target.value);
              }}
            >
              {suppliers.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <div className="purchase-form-action">
            <Button
              primary
              type="submit"
              disabled={
                blocked ||
                !supplier ||
                !amount.trim() ||
                (!product && !name.trim())
              }
            >
              {label("Připravit návrh (demo)")}
            </Button>
          </div>
        </fieldset>
      </form>
      {!suppliers.length && (
        <p className="purchase-muted">
          Nákup potřebuje dodavatele.{" "}
          <Link href="/settings/suppliers">Přidat prvního dodavatele ↗</Link>
        </p>
      )}
      {!product && (
        <p className="purchase-muted">
          Volný název se automaticky nepáruje s ceníkem. Případné překryvy
          ověřte ručně.
        </p>
      )}
    </Card>
  );
}
