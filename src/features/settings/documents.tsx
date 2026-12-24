"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { useDemoRepository, useOwnCompany } from "@/demo/repository";
import {
  documentAccept,
  documentActivityLabels,
  documentListSchema,
  documentTypes,
  formatBytes,
  maxDocumentBytes,
  visibilityLabels,
  type CompanyDocument,
  type DocumentCommand,
  type DocumentList,
} from "@/domain/documents";
import { normalizeCaseState, orderHref } from "@/demo/case-adapter";
import { workspaceScopeSchema } from "@/domain/workspace-access";

const time = (value: string) =>
  new Date(value).toLocaleString("cs-CZ", { timeZone: "Europe/Prague" });

/**
 * Private company documents. With `orderId` it renders the compact attachment panel of one order.
 * The server decides visibility and permissions; the UI only hides controls the server would refuse.
 */
export function CompanyDocuments({ orderId }: { orderId?: string }) {
  const repo = useDemoRepository();
  const ownCompany = useOwnCompany();
  const compact = !!orderId;
  const [list, setList] = useState<DocumentList | null>(null),
    [cursor, setCursor] = useState<string | null>(null),
    [refresh, setRefresh] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [uploadId, setUploadId] = useState(""),
    [visibility, setVisibility] = useState<"members" | "owners">("members"),
    [linkOrder, setLinkOrder] = useState(orderId ?? ""),
    [editing, setEditing] = useState<CompanyDocument | null>(null),
    [deleting, setDeleting] = useState<CompanyDocument | null>(null),
    [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const scopeValue = workspaceScopeSchema.safeParse({
    tenantId: repo.tenantId,
    selectionVersion: repo.selectionVersion,
  });
  const scope = scopeValue.success ? scopeValue.data : null;
  const tenant = repo.tenantId,
    selection = repo.selectionVersion;
  const normalized = normalizeCaseState(repo.state);
  const orders = normalized.orders.filter(
    (o): o is typeof o & { id: string } => !!o.id,
  );
  const orderLabel = (id: string | null) => {
    if (!id) return "Bez vazby";
    const o = orders.find((x) => x.id === id);
    return o ? `${o.number ?? "Zakázka"} · ${o.name}` : "Zakázka";
  };
  const role = list?.role ?? repo.role;
  const canUpload = role === "owner" || role === "operator";

  useEffect(() => {
    if (!repo.cloud || !repo.ready || !tenant || !selection) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const query = new URLSearchParams();
        if (orderId) query.set("order", orderId);
        if (cursor) query.set("before", cursor);
        const r = await fetch(`/api/documents?${query}`, {
          cache: "no-store",
          headers: {
            "x-workspace-id": tenant,
            "x-workspace-selection": String(selection),
          },
          signal: controller.signal,
        });
        if (!r.ok) throw Error();
        const next = documentListSchema.parse(await r.json());
        if (!controller.signal.aborted) setList(next);
      } catch {
        if (!controller.signal.aborted)
          setError(
            "Dokumenty nelze načíst. Ověřte aktuální firmu a oprávnění.",
          );
      }
    })();
    return () => controller.abort();
  }, [repo.cloud, repo.ready, tenant, selection, cursor, refresh, orderId]);

  const reload = () => {
    setCursor(null);
    setRefresh((v) => v + 1);
  };
  const chooseFile = (next: File | null) => {
    setError("");
    setNotice("");
    if (next && next.size > maxDocumentBytes) {
      setError("Soubor je větší než povolené 3 MB.");
      setFile(null);
      if (input.current) input.current.value = "";
      return;
    }
    setFile(next);
    // One id per chosen file: retrying the same upload cannot create duplicates.
    setUploadId(next ? crypto.randomUUID() : "");
  };
  const submitUpload = async () => {
    if (!file || !scope || !uploadId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.set("tenantId", scope.tenantId);
      form.set("selectionVersion", String(scope.selectionVersion));
      form.set("id", uploadId);
      form.set("visibility", visibility);
      form.set("orderId", linkOrder);
      form.set("file", file);
      const r = await fetch("/api/documents", {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(60000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.error ?? "Soubor se nepodařilo nahrát.");
      setFile(null);
      setUploadId("");
      if (input.current) input.current.value = "";
      setNotice("Soubor je uložený v soukromých dokumentech firmy.");
      reload();
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "TimeoutError"
          ? e.message
          : "Nahrání nebylo potvrzeno. Zkuste to znovu, duplikát nevznikne.",
      );
    } finally {
      setBusy(false);
    }
  };
  const mutate = async (command: DocumentCommand, done: string) => {
    if (!scope) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, command }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.error ?? "Změnu nelze potvrdit.");
      setEditing(null);
      setDeleting(null);
      setDeleteConfirmed(false);
      setNotice(done);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Změnu nelze potvrdit.");
    } finally {
      setBusy(false);
    }
  };
  const download = async (doc: CompanyDocument) => {
    if (!scope) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/documents?id=${doc.id}`, {
        cache: "no-store",
        headers: {
          "x-workspace-id": scope.tenantId,
          "x-workspace-selection": String(scope.selectionVersion),
        },
        signal: AbortSignal.timeout(60000),
      });
      if (!r.ok) throw Error();
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName;
      a.rel = "noopener";
      a.hidden = true;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      if (role === "owner") setRefresh((v) => v + 1);
    } catch {
      setError("Soubor nelze stáhnout. Ověřte aktuální firmu a oprávnění.");
    } finally {
      setBusy(false);
    }
  };

  // Local demo mode keeps the order screen (and its baseline references) unchanged.
  if (!repo.cloud)
    return compact ? null : (
      <Card>
        <p>
          Soukromé dokumenty a přílohy jsou dostupné v přihlášeném pracovním
          prostoru.
        </p>
      </Card>
    );

  const uploadForm = canUpload && (
    <form
      className="document-upload"
      aria-label="Nahrát dokument"
      onSubmit={(e) => {
        e.preventDefault();
        void submitUpload();
      }}
    >
      <label>
        <span>Soubor (PDF, obrázek, TXT, CSV, Word, Excel · max. 3 MB)</span>
        <input
          ref={input}
          type="file"
          accept={documentAccept}
          disabled={busy}
          onChange={(e) => chooseFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <label>
        <span>Kdo dokument uvidí</span>
        <select
          value={visibility}
          disabled={busy}
          onChange={(e) =>
            setVisibility(e.target.value as "members" | "owners")
          }
        >
          <option value="members">{visibilityLabels.members}</option>
          {role === "owner" && (
            <option value="owners">{visibilityLabels.owners}</option>
          )}
        </select>
      </label>
      {!compact && (
        <label>
          <span>Příloha zakázky</span>
          <select
            value={linkOrder}
            disabled={busy}
            onChange={(e) => setLinkOrder(e.target.value)}
          >
            <option value="">Bez vazby na zakázku</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {orderLabel(o.id)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="actions">
        <Button primary type="submit" disabled={busy || !file}>
          {busy && file ? "Nahrávám…" : "Nahrát soubor"}
        </Button>
      </div>
    </form>
  );

  const table = !list ? (
    <p role="status">Načítání dokumentů…</p>
  ) : list.items.length === 0 ? (
    <p className={compact ? "order-muted" : undefined}>
      {compact
        ? "K zakázce zatím nejsou přiložené žádné soubory."
        : "Firma zatím nemá žádné dokumenty."}
    </p>
  ) : compact ? (
    <ul className="document-list" aria-label="Přílohy zakázky">
      {list.items.map((doc) => (
        <li key={doc.id}>
          <div>
            <strong className="document-name">{doc.fileName}</strong>
            <small className="settings-muted">
              {documentTypes[doc.mediaType].label} · {formatBytes(doc.size)} ·{" "}
              {visibilityLabels[doc.visibility]}
            </small>
          </div>
          <div className="document-actions">
            <Button
              disabled={busy}
              onClick={() => void download(doc)}
              aria-label={`Stáhnout ${doc.fileName}`}
            >
              Stáhnout
            </Button>
            {doc.canManage && (
              <Button
                disabled={busy}
                onClick={() => {
                  setDeleteConfirmed(false);
                  setDeleting(doc);
                }}
                aria-label={`Smazat ${doc.fileName}`}
              >
                Smazat
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  ) : (
    <div
      className="table-wrap"
      role="region"
      tabIndex={0}
      aria-label={compact ? "Přílohy zakázky" : "Dokumenty firmy"}
    >
      <table className="table document-table">
        <thead>
          <tr>
            <th>Soubor</th>
            {!compact && <th>Zakázka</th>}
            <th>Přístup</th>
            <th>Nahráno</th>
            <th>
              <span className="sr-only">Akce</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.items.map((doc) => (
            <tr key={doc.id}>
              <td>
                <strong className="document-name">{doc.fileName}</strong>
                <small className="settings-muted">
                  {documentTypes[doc.mediaType].label} · {formatBytes(doc.size)}
                </small>
              </td>
              {!compact && (
                <td>
                  {doc.orderId ? (
                    <Link href={orderHref(normalized, doc.orderId)}>
                      {orderLabel(doc.orderId)}
                    </Link>
                  ) : (
                    "Bez vazby"
                  )}
                </td>
              )}
              <td>{visibilityLabels[doc.visibility]}</td>
              <td>{time(doc.uploadedAt)}</td>
              <td className="document-actions">
                <Button
                  disabled={busy}
                  onClick={() => void download(doc)}
                  aria-label={`Stáhnout ${doc.fileName}`}
                >
                  Stáhnout
                </Button>
                {doc.canManage && !compact && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setDeleting(null);
                      setEditing(doc);
                    }}
                    aria-label={`Upravit přístup k ${doc.fileName}`}
                  >
                    Upravit
                  </Button>
                )}
                {doc.canManage && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setEditing(null);
                      setDeleteConfirmed(false);
                      setDeleting(doc);
                    }}
                    aria-label={`Smazat ${doc.fileName}`}
                  >
                    Smazat
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const messages = (
    <>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <p role="status" className="document-status">
        {notice}
      </p>
    </>
  );

  const deletePanel = deleting && (
    <div className="document-confirm" role="group" aria-label="Smazání souboru">
      <p>
        Smazat <strong>{deleting.fileName}</strong>? Obsah se odstraní hned, v
        historii zůstane jen záznam o smazání.
      </p>
      <label className="order-confirm">
        <input
          type="checkbox"
          checked={deleteConfirmed}
          onChange={(e) => setDeleteConfirmed(e.target.checked)}
        />
        Rozumím, soubor nepůjde obnovit.
      </label>
      <div className="actions">
        <Button
          primary
          disabled={busy || !deleteConfirmed}
          onClick={() =>
            void mutate(
              {
                kind: "delete",
                id: deleting.id,
                expectedRevision: deleting.revision,
                confirmed: true,
              },
              "Soubor byl smazán.",
            )
          }
        >
          Smazat soubor
        </Button>
        <Button disabled={busy} onClick={() => setDeleting(null)}>
          Zrušit
        </Button>
      </div>
    </div>
  );

  if (compact)
    return (
      <Card className="document-panel">
        <h3>Přílohy</h3>
        {messages}
        {table}
        {deletePanel}
        {uploadForm}
        <Link href="/settings/documents">Všechny dokumenty firmy ↗</Link>
      </Card>
    );

  return (
    <section
      className="settings-workspace document-workspace"
      aria-label="Soukromé dokumenty firmy"
    >
      <div className="settings-section-heading">
        <div>
          <h2>Soukromé dokumenty</h2>
          <p className="settings-muted">
            Soubory vidí jen členové této firmy. Dokumenty „jen pro vlastníky“
            ostatním role nezobrazí vůbec.
            {ownCompany ? "" : " Používejte zatím jen fiktivní soubory."}
          </p>
        </div>
        <Link className="button" href="/settings">
          Zpět do nastavení
        </Link>
      </div>
      {repo.readOnly && (
        <p>Máte přístup pouze pro čtení: soubory můžete stahovat.</p>
      )}
      {messages}
      {uploadForm && <Card>{uploadForm}</Card>}
      <Card>
        <div className="settings-section-heading">
          <h3>Dokumenty firmy</h3>
          {list && (
            <span className="settings-muted">
              Využito {formatBytes(list.usedBytes)} z{" "}
              {formatBytes(list.quotaBytes)}
            </span>
          )}
        </div>
        {table}
        {deletePanel}
        {editing && (
          <form
            className="document-upload"
            aria-label={`Úprava: ${editing.fileName}`}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void mutate(
                {
                  kind: "update",
                  id: editing.id,
                  expectedRevision: editing.revision,
                  visibility:
                    data.get("visibility") === "owners" ? "owners" : "members",
                  orderId: String(data.get("orderId") ?? "") || null,
                },
                "Přístup a vazba souboru byly uloženy.",
              );
            }}
          >
            <h4>{editing.fileName}</h4>
            <label>
              <span>Kdo dokument uvidí</span>
              <select name="visibility" defaultValue={editing.visibility}>
                <option value="members">{visibilityLabels.members}</option>
                {role === "owner" && (
                  <option value="owners">{visibilityLabels.owners}</option>
                )}
              </select>
            </label>
            <label>
              <span>Příloha zakázky</span>
              <select name="orderId" defaultValue={editing.orderId ?? ""}>
                <option value="">Bez vazby na zakázku</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {orderLabel(o.id)}
                  </option>
                ))}
              </select>
            </label>
            <div className="actions">
              <Button primary type="submit" disabled={busy}>
                Uložit
              </Button>
              <Button disabled={busy} onClick={() => setEditing(null)}>
                Zrušit
              </Button>
            </div>
          </form>
        )}
        <div className="actions">
          <Button disabled={busy || !cursor} onClick={() => setCursor(null)}>
            Nejnovější
          </Button>
          <Button
            disabled={busy || !list?.nextBeforeId}
            onClick={() => setCursor(list!.nextBeforeId)}
          >
            Starší
          </Button>
        </div>
      </Card>
      {role === "owner" && list && (
        <Card>
          <h3>Kdo s dokumenty pracoval</h3>
          {list.activity.length === 0 ? (
            <p className="settings-muted">Zatím bez záznamů.</p>
          ) : (
            <ol className="document-activity">
              {list.activity.map((a) => (
                <li key={a.id}>
                  <span>
                    {a.actorEmail ?? "Bývalý člen"}{" "}
                    {documentActivityLabels[a.kind]} „{a.fileName}“
                  </span>
                  <small className="settings-muted">{time(a.recordedAt)}</small>
                </li>
              ))}
            </ol>
          )}
          <p className="settings-muted">
            Posledních 20 událostí vidí jen vlastníci firmy.
          </p>
        </Card>
      )}
    </section>
  );
}
