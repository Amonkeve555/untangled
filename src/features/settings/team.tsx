"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { useCloudStore } from "@/demo/cloud-provider";
import {
  roleLabels,
  teamContextSchema,
  type TeamContext,
} from "@/domain/workspace-access";

type Review = { text: string; body: Record<string, unknown> };
export function TeamSettings() {
  const store = useCloudStore();
  const [workspaceName, setWorkspaceName] = useState(""),
    [creation, setCreation] = useState<{ id: string; name: string } | null>(
      null,
    );
  const [context, setContext] = useState<TeamContext | null>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(""),
    [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [role, setRole] = useState<"operator" | "viewer">("viewer"),
    [code, setCode] = useState("");
  const [invitation, setInvitation] = useState<{
      id: string;
      code: string;
      email: string;
      role: string;
    } | null>(null),
    [issued, setIssued] = useState(false),
    [joined, setJoined] = useState<{ name: string; role: string } | null>(null);
  const [review, setReview] = useState<Review | null>(null),
    [ack, setAck] = useState(false),
    [discard, setDiscard] = useState(false);
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/team", { cache: "no-store" });
      if (!r.ok) throw Error();
      const c = teamContextSchema.parse(await r.json());
      setContext(c);
      store?.acceptAccess(c);
      setName(c.name ?? "");
      setTarget(c.scope.tenantId);
      return c;
    } catch {
      setError("Tým nelze načíst. Zkuste to znovu.");
      return null;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!store) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/team", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const c = teamContextSchema.parse(await response.json());
        if (!controller.signal.aborted) {
          setContext(c);
          store.acceptAccess(c);
          setName(c.name ?? "");
          setTarget(c.scope.tenantId);
        }
      } catch {
        if (!controller.signal.aborted)
          setError("Tým nelze načíst. Zkuste to znovu.");
      }
    })();
    return () => controller.abort();
  }, [store]);
  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    setStatus("");
    setJoined(null);
    try {
      const r = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error ?? "Změnu nelze potvrdit.");
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Změnu nelze potvrdit.");
      return null;
    } finally {
      setBusy(false);
    }
  };
  const management = (command: Record<string, unknown>) => ({
    action: "manage",
    scope: context!.scope,
    teamRevision: context!.teamRevision,
    command,
  });
  const apply = async (body: Record<string, unknown>) => {
    const data = await send(body);
    if (data) {
      const c = teamContextSchema.parse(data);
      setContext(c);
      store?.acceptAccess(c);
      setReview(null);
      setStatus("Změna týmu byla potvrzena.");
      return true;
    }
    return false;
  };
  const mismatch =
    !!context &&
    !!store?.snapshot &&
    (store.snapshot.tenantId !== context.scope.tenantId ||
      store.snapshot.selectionVersion !== context.scope.selectionVersion);
  const owner = context?.role === "owner" && !mismatch;
  if (!store)
    return (
      <Card>
        <p>Správa týmu je dostupná po přihlášení.</p>
      </Card>
    );
  return (
    <section
      className="settings-workspace team-workspace"
      aria-label="Firma a tým"
    >
      <div className="settings-section-heading">
        <div>
          <h2>Členové a pracovní prostory</h2>
          <p className="settings-muted">
            Sdílejte firmu s kolegy, kteří tu mají ověřený účet. Pozvánku
            předáte sami; aplikace e-mail neposílá.
          </p>
        </div>
        <Link className="button" href="/settings">
          Zpět do nastavení
        </Link>
      </div>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      <Button disabled={busy} onClick={() => void load()}>
        Načíst tým znovu
      </Button>
      {!context && <p role="status">Načítání týmu…</p>}
      {context && (
        <>
          {(mismatch || !context.role) && (
            <Card>
              <p>
                Výběr firmy nebo vaše oprávnění se změnily. Zkopírujte rozepsané
                údaje a obnovte stránku, případně vyberte jinou dostupnou firmu.
              </p>
              <Button onClick={() => window.location.reload()}>
                Obnovit stránku
              </Button>
            </Card>
          )}
          <Card>
            <h3>Pracovní prostor</h3>
            <p>
              {context.name ?? "Přístup byl odebrán"}{" "}
              {context.role && `· ${roleLabels[context.role]}`}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!ack) return;
                const saved = await store.flush();
                if (!saved && !discard) {
                  setDiscard(true);
                  setError(
                    "Uložení není potvrzené. Zkopírujte rozepsané údaje. Přepnutí bez uložení je potřeba výslovně potvrdit.",
                  );
                  return;
                }
                const data = await send({
                  action: "switch",
                  scope: context.scope,
                  targetTenant: target,
                });
                if (data) {
                  store.allowDiscardAndLeave();
                  // A full document load clears all workspace state and in-memory drafts after switching.
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  window.location.assign("/");
                }
              }}
            >
              <label>
                Dostupná firma
                <select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setAck(false);
                    setDiscard(false);
                  }}
                  disabled={busy}
                >
                  {!context.role && (
                    <option value={context.scope.tenantId}>
                      Nedostupná firma
                    </option>
                  )}
                  {context.workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} · {w.kind === "empty" ? "Vlastní firma" : "Demo"}{" "}
                      · {roleLabels[w.role]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                />{" "}
                Rozpracované údaje mám uložené nebo zkopírované a chci přepnout
                firmu.
              </label>
              <Button
                disabled={busy || !ack || target === context.scope.tenantId}
                type="submit"
              >
                {discard ? "Přepnout bez uložení" : "Přepnout firmu"}
              </Button>
            </form>
          </Card>
          <Card>
            <h3>Nová vlastní firma</h3>
            <p className="settings-muted">
              Začíná prázdná, bez ukázkových e-mailů, zakázek, zboží a
              dodavatelů. Po vytvoření ji vyberete v přehledu výše; data se mezi
              firmami nepřesouvají.
            </p>
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                const request = creation ?? {
                  id: crypto.randomUUID(),
                  name: workspaceName.trim(),
                };
                setCreation(request);
                const data = await send({
                  action: "create-workspace",
                  scope: context.scope,
                  id: request.id,
                  name: request.name,
                  confirmed: true,
                });
                if (data) {
                  const c = teamContextSchema.parse(data);
                  setContext(c);
                  setTarget(request.id);
                  setAck(false);
                  setDiscard(false);
                  setCreation(null);
                  setWorkspaceName("");
                  setStatus(
                    `Firma ${request.name} byla vytvořena. Přepněte ji v přehledu výše.`,
                  );
                }
              }}
            >
              <label>
                Název nové firmy
                <input
                  value={workspaceName}
                  placeholder="Např. Truhlářství Novák"
                  maxLength={120}
                  required
                  disabled={busy || !!creation}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                />
              </label>
              <Button
                type="submit"
                disabled={
                  busy || mismatch || !context.role || !workspaceName.trim()
                }
              >
                {creation
                  ? "Znovu potvrdit vytvoření firmy"
                  : "Vytvořit prázdnou firmu"}
              </Button>
              {creation && (
                <p>
                  Pokud se potvrzení ztratilo, opakujte stejný požadavek.
                  Načtení přehledu ukáže případně již vytvořenou firmu.
                </p>
              )}
            </form>
          </Card>
          <Card>
            <h3>Přijmout pozvánku</h3>
            <p className="settings-muted">
              Použijte kód od vlastníka firmy. Pozvánka platí 24 hodin a pouze
              pro váš ověřený e-mail. Přijetí nepřepne firmu ani nepřesune data.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const data = await send({
                  action: "accept",
                  code: code.trim(),
                });
                if (data) {
                  setCode("");
                  const next = await load();
                  const firm = next?.workspaces.find(
                    (w) => w.id === data.tenantId,
                  );
                  if (firm) {
                    setTarget(firm.id);
                    setAck(false);
                    setDiscard(false);
                  }
                  setJoined({
                    name: firm?.name ?? "nové firmy",
                    role: firm ? roleLabels[firm.role] : "",
                  });
                  setStatus(
                    firm
                      ? `Byli jste úspěšně přidáni do firmy „${firm.name}“.`
                      : "Byli jste úspěšně přidáni do firmy.",
                  );
                }
              }}
            >
              {joined && (
                <div className="team-joined" role="status">
                  <strong>✓ Úspěšně přidáno do firmy „{joined.name}“</strong>
                  <p>
                    {joined.role && <>Vaše role: {joined.role}. </>}
                    Firmu jsme předvybrali v části Pracovní prostor výše, kde se
                    do ní můžete přepnout.
                  </p>
                </div>
              )}
              <label>
                Kód pozvánky
                <input
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  maxLength={43}
                />
              </label>
              <Button
                type="submit"
                disabled={busy || code.trim().length !== 43}
              >
                Přijmout pozvánku
              </Button>
            </form>
          </Card>
          {owner ? (
            <>
              <Card>
                <h3>Název firmy</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apply(management({ kind: "rename", name }));
                  }}
                >
                  <label>
                    Název
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={120}
                      required
                    />
                  </label>
                  <Button type="submit" disabled={busy || !name.trim()}>
                    Uložit název
                  </Button>
                </form>
              </Card>
              <Card>
                <h3>Pozvat člena</h3>
                <p className="settings-muted">
                  Vlastník spravuje tým a data firmy. Pracovník upravuje
                  obchodní data. Čtenář si je může prohlížet. Pozvaný potřebuje
                  existující ověřený účet.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    let next = invitation;
                    if (!next) {
                      const bytes = crypto.getRandomValues(new Uint8Array(32));
                      next = {
                        id: crypto.randomUUID(),
                        code: btoa(String.fromCharCode(...bytes))
                          .replaceAll("+", "-")
                          .replaceAll("/", "_")
                          .replace(/=+$/, ""),
                        email: email.trim().toLowerCase(),
                        role,
                      };
                      setInvitation(next);
                    }
                    if (await apply(management({ kind: "invite", ...next }))) {
                      setIssued(true);
                    }
                  }}
                >
                  <label>
                    E-mail pozvaného
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={busy || !!invitation}
                      required
                      maxLength={254}
                    />
                  </label>
                  <label>
                    Oprávnění
                    <select
                      value={role}
                      onChange={(e) =>
                        setRole(e.target.value as "viewer" | "operator")
                      }
                      disabled={busy || !!invitation}
                    >
                      <option value="viewer">Pouze čtení</option>
                      <option value="operator">Pracovník</option>
                    </select>
                  </label>
                  <Button type="submit" disabled={busy || issued}>
                    {invitation && !issued
                      ? "Znovu potvrdit stejnou pozvánku"
                      : "Vytvořit pozvánku"}
                  </Button>
                </form>
                {invitation && (
                  <>
                    <p>
                      {issued
                        ? `Kód pro ${invitation.email}. Zkopírujte jej a předejte příjemci; po opuštění stránky jej znovu nezobrazíme.`
                        : "Potvrzení pozvánky se nepodařilo. Kód zůstává připravený; načtěte tým znovu a opakujte stejný požadavek."}
                    </p>
                    <label>
                      Kód k předání
                      <input
                        readOnly
                        value={invitation.code}
                        autoComplete="off"
                      />
                    </label>
                    <Button
                      disabled={busy}
                      onClick={() => {
                        setInvitation(null);
                        setIssued(false);
                        setEmail("");
                      }}
                    >
                      Připravit další pozvánku
                    </Button>
                  </>
                )}
              </Card>
              <Card>
                <h3>Členové</h3>
                <p className="settings-muted">
                  Firma musí mít alespoň jednoho vlastníka. Před odebráním
                  posledního vlastníka nejprve povyšte jiného člena.
                </p>
                <div
                  className="table-wrap"
                  role="region"
                  aria-label="Členové firmy"
                  tabIndex={0}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Účet</th>
                        <th>Oprávnění</th>
                        <th>Změna</th>
                      </tr>
                    </thead>
                    <tbody>
                      {context.members.map((m) => (
                        <tr key={m.userId}>
                          <td>{m.email ?? "Člen firmy"}</td>
                          <td>{roleLabels[m.role]}</td>
                          <td>
                            <label
                              className="sr-only"
                              htmlFor={`role-${m.userId}`}
                            >
                              Nová role pro {m.email}
                            </label>
                            <select
                              id={`role-${m.userId}`}
                              value={m.role}
                              disabled={busy}
                              onChange={(e) =>
                                setReview({
                                  text: `Změnit oprávnění účtu ${m.email} z ${roleLabels[m.role]} na ${roleLabels[e.target.value as keyof typeof roleLabels]}?`,
                                  body: management({
                                    kind: "role",
                                    userId: m.userId,
                                    expectedRole: m.role,
                                    role: e.target.value,
                                    confirmed: true,
                                  }),
                                })
                              }
                            >
                              {Object.entries(roleLabels).map(([v, label]) => (
                                <option key={v} value={v}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <Button
                              disabled={busy}
                              onClick={() =>
                                setReview({
                                  text: `Odebrat účtu ${m.email} přístup do firmy ${context.name}?`,
                                  body: management({
                                    kind: "remove",
                                    userId: m.userId,
                                    expectedRole: m.role,
                                    confirmed: true,
                                  }),
                                })
                              }
                            >
                              Odebrat
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
              <Card>
                <h3>Pozvánky</h3>
                {context.invitations.length === 0 && <p>Žádné pozvánky.</p>}
                {context.invitations.map((i) => (
                  <div key={i.id} className="team-invitation">
                    <p>
                      {i.email} · {roleLabels[i.role]} ·{" "}
                      {i.status === "accepted"
                        ? "Přijata"
                        : i.status === "revoked"
                          ? "Zrušena"
                          : `Platnost do ${new Date(i.expires_at).toLocaleString("cs-CZ", { timeZone: "Europe/Prague" })}`}
                    </p>
                    {i.status === "pending" && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          setReview({
                            text: `Zrušit pozvánku pro ${i.email}?`,
                            body: management({
                              kind: "revoke-invite",
                              id: i.id,
                              confirmed: true,
                            }),
                          })
                        }
                      >
                        Zrušit pozvánku
                      </Button>
                    )}
                  </div>
                ))}
              </Card>
              <Card>
                <h3>Historie správy týmu</h3>
                {context.events.length === 0 ? (
                  <p>Zatím bez změn.</p>
                ) : (
                  <ul>
                    {context.events.map((e) => (
                      <li key={e.team_revision}>
                        {new Date(e.recorded_at).toLocaleString("cs-CZ", {
                          timeZone: "Europe/Prague",
                        })}{" "}
                        ·{" "}
                        {(
                          {
                            "invite-created": "Vytvoření pozvánky",
                            "invite-accepted": "Přijetí pozvánky",
                            "invite-revoked": "Zrušení pozvánky",
                            "role-changed": "Změna oprávnění",
                            "member-removed": "Odebrání člena",
                            renamed: "Změna názvu",
                            "workspace-created": "Vytvoření firmy",
                          } as Record<string, string>
                        )[e.kind] ?? "Změna týmu"}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          ) : (
            <Card>
              <p>Členy a pozvánky spravuje vlastník firmy.</p>
            </Card>
          )}
          {review && (
            <Card>
              <div role="region" aria-label="Potvrzení změny týmu">
                <h3>Potvrdit změnu</h3>
                <p>{review.text}</p>
                <div className="actions">
                  <Button
                    disabled={busy}
                    onClick={() => void apply(review.body)}
                  >
                    Potvrdit změnu
                  </Button>
                  <Button disabled={busy} onClick={() => setReview(null)}>
                    Zrušit
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </>
      )}
    </section>
  );
}
