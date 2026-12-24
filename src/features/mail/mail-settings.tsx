"use client";
import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import {
  gmailPrimaryOnly,
  suggestImapHost,
  suggestSmtpHost,
} from "@/domain/mail-sync";
import { GmailGuide } from "./gmail-guide";

type Connection = {
  mailboxId: string;
  imapHost: string;
  smtpHost?: string | null;
  username: string;
  connectedAt: string;
  lastSyncAt: string | null;
  lastError: string | null;
};
const time = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("cs-CZ", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "zatím ne";

/** Owner connects the company's existing mailbox over IMAP (read-only). */
export function MailSettings() {
  const repository = useDemoRepository();
  const [status, setStatus] = useState<{
    enabled: boolean;
    connections: Connection[];
  } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [address, setAddress] = useState(""),
    [label, setLabel] = useState(""),
    [imapHost, setImapHost] = useState(""),
    [hostTouched, setHostTouched] = useState(false),
    [smtpHost, setSmtpHost] = useState(""),
    [smtpTouched, setSmtpTouched] = useState(false),
    [smtpPort, setSmtpPort] = useState<465 | 587>(465),
    [username, setUsername] = useState(""),
    [userTouched, setUserTouched] = useState(false),
    [password, setPassword] = useState("");
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const refresh = useCallback(
    () =>
      fetch("/api/mail", { cache: "no-store" })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error);
          setStatus(data);
          setLoadError("");
        })
        .catch((reason) =>
          setLoadError(
            reason instanceof Error && reason.message
              ? reason.message
              : "Stav schránek nelze načíst.",
          ),
        ),
    [],
  );
  const cloud = repository.cloud;
  useEffect(() => {
    if (cloud)
      fetch("/api/mail", { cache: "no-store" })
        .then((response) => response.json())
        .then((data) =>
          data && Array.isArray(data.connections)
            ? setStatus(data)
            : setLoadError(data?.error ?? "Stav schránek nelze načíst."),
        )
        .catch(() => setLoadError("Stav schránek nelze načíst."));
  }, [cloud]);
  const run = async (
    command: Parameters<typeof repository.executeMail>[0],
    success: string,
  ) => {
    setPending(true);
    setError("");
    setNotice("");
    const result = await repository.executeMail(command);
    setPending(false);
    if (result.error) setError(result.error);
    else setNotice(success);
    await refresh();
    return !result.error;
  };
  if (!repository.cloud)
    return (
      <Card>
        <p>Připojení e-mailu je dostupné jen v přihlášené cloudové verzi.</p>
      </Card>
    );
  const owner = repository.role === "owner";
  const mailboxes = (repository.state.mailboxes ?? []).filter(
    (box) =>
      box.connection === "connected" ||
      status?.connections.some((c) => c.mailboxId === box.id),
  );
  return (
    <section className="settings-workspace mail-settings">
      <Card>
        <h2>Jak to funguje</h2>
        <ul>
          <li>
            Aplikace se ke schránce přihlásí přes standardní protokol IMAP a
            načte nové zprávy z Doručené pošty za posledních 14 dní.
          </li>
          <li>
            Při načítání poštu jen čte: nic nemaže, nepřesouvá ani neoznačuje
            jako přečtené. Zprávu přesune do koše, jen když to při mazání sami
            zvolíte. Odpověď odešle až poté, co ji zkontrolujete a potvrdíte.
          </li>
          <li>
            Použijte <strong>heslo pro aplikace</strong>, ne hlavní heslo k
            účtu. U Seznamu ho najdete v nastavení účtu pod Zabezpečení, u
            Gmailu v Účtu Google pod Zabezpečení. Heslo se ukládá šifrovaně a už
            se nikde nezobrazí.
          </li>
          <li>
            Schránky Microsoft (Outlook, Office 365) přihlášení heslem přes IMAP
            nepodporují.
          </li>
        </ul>
      </Card>
      <GmailGuide />
      <div role="status">
        {(error || loadError) && (
          <p className="settings-error">{error || loadError}</p>
        )}
        {notice && <p className="settings-notice">{notice}</p>}
      </div>
      <Card>
        <h2>Připojené schránky</h2>
        {mailboxes.length ? (
          <ul className="mail-settings-list">
            {mailboxes.map((box) => {
              const info = status?.connections.find(
                (c) => c.mailboxId === box.id,
              );
              return (
                <li key={box.id}>
                  <div>
                    <strong>{box.label}</strong> · {box.address}
                    <p className="settings-muted">
                      {box.connection === "connected"
                        ? info
                          ? `Čtení ${info.imapHost} · odesílání ${info.smtpHost ?? "nenastaveno, připojte znovu"} · poslední načtení ${time(info.lastSyncAt)}`
                          : "Chybí přihlašovací údaje, připojte schránku znovu."
                        : "Odpojeno. Stažené zprávy zůstávají v aplikaci."}
                    </p>
                    {info?.lastError && (
                      <p className="settings-error">{info.lastError}</p>
                    )}
                    {box.connection === "connected" &&
                      info &&
                      /(^|\.)(gmail|googlemail)\.com$/.test(info.imapHost) && (
                        <label className="mail-settings-option">
                          <input
                            type="checkbox"
                            role="switch"
                            className="mail-switch-input"
                            disabled={!owner || pending}
                            checked={gmailPrimaryOnly(repository.state, box.id)}
                            onChange={(event) =>
                              void run(
                                {
                                  kind: "mail-sync-settings",
                                  mailboxId: box.id,
                                  gmailPrimaryOnly: event.target.checked,
                                },
                                event.target.checked
                                  ? "Načítají se jen e-maily ze záložky Hlavní."
                                  : "Načítají se e-maily ze všech záložek.",
                              )
                            }
                          />
                          <span className="mail-switch" aria-hidden="true" />
                          <span>
                            Načítat jen záložku Hlavní
                            <small>
                              Bez Promoakcí, Sociálních sítí, Aktualizací a Fór
                            </small>
                          </span>
                        </label>
                      )}
                  </div>
                  {owner && box.connection === "connected" && (
                    <Button
                      disabled={pending}
                      onClick={() =>
                        void run(
                          { kind: "mail-disconnect", mailboxId: box.id },
                          "Schránka byla odpojena. Heslo bylo smazáno.",
                        )
                      }
                    >
                      Odpojit
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="settings-muted">Zatím není připojená žádná schránka.</p>
        )}
        {mailboxes.some((box) => box.connection === "connected") &&
          !repository.readOnly && (
            <Button
              primary
              disabled={pending}
              onClick={() =>
                void (async () => {
                  setPending(true);
                  setError("");
                  setNotice("");
                  const result = await repository.executeMail({
                    kind: "mail-sync",
                  });
                  setPending(false);
                  if (result.error) setError(result.error);
                  else
                    setNotice(
                      `Načteno nových zpráv: ${Number(result.report.added ?? 0)}.`,
                    );
                  await refresh();
                })()
              }
            >
              {pending ? "Pracuji…" : "Načíst nové e-maily"}
            </Button>
          )}
      </Card>
      {owner ? (
        <Card className="purchase-form">
          <h2>Připojit schránku</h2>
          {status && !status.enabled && (
            <p className="settings-error">
              Připojení e-mailu zatím není na serveru zapnuté (chybí šifrovací
              klíč). Kontaktujte správce.
            </p>
          )}
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const ok = await run(
                {
                  kind: "mail-connect",
                  address: address.trim(),
                  label: label.trim() || undefined,
                  imapHost: imapHost.trim(),
                  smtpHost: smtpHost.trim(),
                  smtpPort,
                  username: username.trim(),
                  password,
                },
                "Schránka je připojená. Nové zprávy načtete tlačítkem Načíst nové e-maily.",
              );
              setPassword("");
              if (ok) {
                setAddress("");
                setLabel("");
                setImapHost("");
                setSmtpHost("");
                setUsername("");
                setHostTouched(false);
                setSmtpTouched(false);
                setUserTouched(false);
              }
            }}
          >
            <fieldset disabled={pending || status?.enabled === false}>
              <label>
                E-mailová adresa
                <input
                  type="email"
                  required
                  maxLength={320}
                  autoComplete="off"
                  value={address}
                  onChange={(event) => {
                    const value = event.target.value;
                    setAddress(value);
                    if (!hostTouched) {
                      setImapHost(suggestImapHost(value));
                      if (!smtpTouched)
                        setSmtpHost(suggestSmtpHost(suggestImapHost(value)));
                    }
                    if (!userTouched) setUsername(value.trim());
                  }}
                  placeholder="poptavky@firma.cz"
                />
              </label>
              <label>
                Název schránky (nepovinné)
                <input
                  maxLength={200}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Například Poptávky"
                />
              </label>
              <label>
                Server IMAP
                <input
                  required
                  maxLength={253}
                  autoComplete="off"
                  value={imapHost}
                  onChange={(event) => {
                    setHostTouched(true);
                    setImapHost(event.target.value);
                    if (!smtpTouched)
                      setSmtpHost(suggestSmtpHost(event.target.value));
                  }}
                  placeholder="imap.seznam.cz"
                />
              </label>
              <label>
                Server SMTP (odesílání)
                <input
                  required
                  maxLength={253}
                  autoComplete="off"
                  value={smtpHost}
                  onChange={(event) => {
                    setSmtpTouched(true);
                    setSmtpHost(event.target.value);
                  }}
                  placeholder="smtp.seznam.cz"
                />
              </label>
              <label>
                Zabezpečení odesílání
                <select
                  value={smtpPort}
                  onChange={(event) =>
                    setSmtpPort(event.target.value === "587" ? 587 : 465)
                  }
                >
                  <option value={465}>Port 465 (SSL/TLS)</option>
                  <option value={587}>Port 587 (STARTTLS)</option>
                </select>
              </label>
              <label>
                Uživatelské jméno
                <input
                  required
                  maxLength={320}
                  autoComplete="off"
                  value={username}
                  onChange={(event) => {
                    setUserTouched(true);
                    setUsername(event.target.value);
                  }}
                />
              </label>
              <label>
                Heslo pro aplikace
                <input
                  type="password"
                  required
                  maxLength={500}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <p className="settings-muted">
                Připojení probíhá zabezpečeně (čtení port 993, TLS). Nejdřív
                ověříme čtení i odesílání, teprve potom se schránka uloží.
              </p>
              <Button primary type="submit">
                {pending ? "Ověřuji…" : "Ověřit a připojit"}
              </Button>
            </fieldset>
          </form>
        </Card>
      ) : (
        <Card>
          <p className="settings-muted">
            Schránky připojuje a odpojuje vlastník firmy.
          </p>
        </Card>
      )}
    </section>
  );
}
