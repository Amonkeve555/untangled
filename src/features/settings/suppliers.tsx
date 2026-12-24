"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import { Button, Card } from "@/components/ui";
import {
  useCompanyLabel,
  useDemoRepository,
  useOwnCompany,
} from "@/demo/repository";
import { supplierHref, supplierRows } from "@/domain/suppliers";
import {
  AddSupplierForm,
  SupplierActions,
  SupplierContacts,
} from "@/features/catalog/add-forms";
export function Suppliers() {
  const ownCompany = useOwnCompany(),
    label = useCompanyLabel();
  const repository = useDemoRepository(),
    params = useSearchParams(),
    router = useRouter();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const rows = supplierRows(repository.state),
    selected = rows.find((supplier) => supplier.id === params.get("supplier"));
  const navigating = useRef(false);
  useEffect(() => {
    if (!navigating.current) return;
    navigating.current = false;
    const heading = document.getElementById("supplier-detail-heading");
    heading?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width:1100px)").matches)
      heading?.scrollIntoView({ block: "start" });
  }, [selected?.id]);
  const select = (id: string) => {
    if (selected?.id === id) {
      const heading = document.getElementById("supplier-detail-heading");
      heading?.focus({ preventScroll: true });
      if (window.matchMedia("(max-width:1100px)").matches)
        heading?.scrollIntoView({ block: "start" });
    } else navigating.current = true;
  };
  const needle = query.trim().toLocaleLowerCase("cs");
  const visible = rows.filter((supplier) =>
    [
      supplier.name,
      supplier.description,
      ...supplier.products.map((product) => product.name),
    ].some((text) => text.toLocaleLowerCase("cs").includes(needle)),
  );
  if (!repository.ready) return <Card role="status">Načítání dodavatelů…</Card>;
  return (
    <section className="settings-workspace" aria-label="Adresář dodavatelů">
      <div className="settings-hero">
        <div>
          <div className="eyebrow">FIREMNÍ ZNALOSTI</div>
          <h2>Dodavatelé v souvislostech</h2>
          <p>Sortiment a nákupní návrhy z adresáře firmy.</p>
        </div>
        <div className="catalog-hero-actions">
          {!repository.readOnly && (
            <Button
              primary
              aria-expanded={adding}
              onClick={() => {
                setNotice("");
                setAdding(!adding);
              }}
            >
              + Přidat dodavatele
            </Button>
          )}
          <Link className="button" href="/settings">
            ← Nastavení
          </Link>
        </div>
      </div>
      <p className="settings-muted settings-directory-note">
        Aplikace dodavatelům nic neposílá. Dokud není dokončené zabezpečení pro
        ostrá data, zadávejte jen smyšlené kontakty.
      </p>
      <AddSupplierForm
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(name) => {
          setAdding(false);
          setNotice(`Dodavatel ${name} je uložen.`);
        }}
      />
      {notice && (
        <p className="inventory-notice" role="status">
          {notice}
        </p>
      )}
      <label className="settings-search">
        Hledat dodavatele nebo materiál
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Název, sortiment nebo materiál…"
        />
      </label>
      <div className="settings-supplier-layout">
        <div className="settings-supplier-list">
          {visible.map((supplier) => (
            <Card
              key={supplier.id}
              className={selected?.id === supplier.id ? "selected" : ""}
            >
              <div className="settings-card-heading">
                <span className="settings-category">{supplier.focus}</span>
                <span className="settings-badge">
                  {supplier.id === "supplier-a" || supplier.id === "supplier-b"
                    ? "Ukázka"
                    : "Přidáno"}
                </span>
              </div>
              <h3>{supplier.name}</h3>
              <p className="settings-muted">{supplier.description}</p>
              <div className="settings-supplier-stats">
                <span>
                  Položky v ceníku: <strong>{supplier.products.length}</strong>
                </span>
                <span>
                  Nepřijaté návrhy:{" "}
                  <strong>
                    {
                      supplier.purchases.filter(
                        (purchase) => !purchase.received,
                      ).length
                    }
                  </strong>
                </span>
              </div>
              <Link
                className="button"
                href={supplierHref(supplier.id)}
                onClick={() => select(supplier.id)}
                scroll={false}
              >
                Detail {supplier.name} ↗
              </Link>
            </Card>
          ))}
          {!visible.length && (
            <Card>
              <h3>Žádní odpovídající dodavatelé</h3>
              <p className="settings-muted">Zkuste jiný název nebo materiál.</p>
            </Card>
          )}
        </div>
        <Card className="settings-supplier-detail">
          {selected ? (
            <>
              <div className="eyebrow">DETAIL DODAVATELE</div>
              <h3 id="supplier-detail-heading" tabIndex={-1}>
                {selected.name}
              </h3>
              <p className="settings-muted">{selected.description}</p>
              <SupplierActions
                key={selected.id}
                supplierId={selected.id}
                onDeleted={(name) => {
                  router.push(supplierHref(), { scroll: false });
                  setNotice(`Dodavatel ${name} je smazaný.`);
                }}
              />
              <h4>Kontakty</h4>
              <SupplierContacts
                key={selected.id}
                supplierId={selected.id}
                contacts={("contacts" in selected && selected.contacts) || []}
              />
              <h4>Sortiment</h4>
              {selected.products.map((product) => (
                <Link
                  className="settings-record"
                  key={product.id}
                  href={product.href}
                >
                  <strong>{product.name} ↗</strong>
                  <small>Otevřít materiál ve skladu</small>
                </Link>
              ))}
              <h4>Propojené nákupy</h4>
              {selected.purchases.length ? (
                selected.purchases.map((purchase) => (
                  <Link
                    className="settings-record"
                    key={purchase.id}
                    href={purchase.href}
                  >
                    <strong>{purchase.name} ↗</strong>
                    <small>
                      {purchase.quantityLabel} ·{" "}
                      {purchase.received
                        ? label("Přijato (demo)")
                        : purchase.approved
                          ? label("Schváleno (demo)")
                          : "Čeká na schválení"}
                    </small>
                  </Link>
                ))
              ) : (
                <p className="settings-muted">
                  Žádné nákupní návrhy u tohoto dodavatele.
                </p>
              )}
              <p className="settings-muted">
                Vazby vycházejí z{" "}
                {ownCompany ? "vašeho skladu" : "ukázkového ceníku"} a
                dodavatele zvoleného v nákupu. Nákup vyžaduje samostatné
                schválení.
              </p>
            </>
          ) : (
            <>
              <div className="eyebrow">SOUVISLOSTI</div>
              <h3>
                {params.has("supplier")
                  ? "Dodavatel není dostupný"
                  : "Vyberte dodavatele"}
              </h3>
              <p className="settings-muted">
                Otevřete detail pro materiály a související nákupy. Dodavatele z
                jiných záznamů automaticky nepřiřazujeme.
              </p>
            </>
          )}
        </Card>
      </div>
    </section>
  );
}
