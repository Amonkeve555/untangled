"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { inboxHref } from "@/domain/inbox";
import { useHydrated } from "@/demo/repository";
import { useCloudStore } from "@/demo/cloud-provider";
import { Wordmark } from "./wordmark";
import { Icon } from "./icon";
import { Button } from "./ui";
import { AccountMenu } from "./account-menu";
const pageCopy = {
  access: [
    "NASTAVENÍ / BEZPEČNOST",
    "Přístupy a uchovávání dat",
    "Kontrola členů a úklid starých záznamů.",
  ],
  company: [
    "NASTAVENÍ / FIRMA",
    "Údaje firmy",
    "Název, IČO a kontakty na vašich nabídkách.",
  ],
  news: [
    "NASTAVENÍ / VERZE",
    "Co je nového",
    "Co přinesla která verze aplikace.",
  ],
  documents: [
    "NASTAVENÍ / DOKUMENTY",
    "Dokumenty firmy",
    "Soukromé soubory a přílohy zakázek.",
  ],
  actions: [
    "NASTAVENÍ / KONTROLA AKCÍ",
    "Schvalování a fronta",
    "Přesný obsah, schválení a ukázkové provedení.",
  ],
  team: [
    "NASTAVENÍ / PŘÍSTUP",
    "Firma a tým",
    "Pracovní prostory, členové a oprávnění.",
  ],
  history: [
    "NASTAVENÍ / PRACOVNÍ PROSTOR",
    "Historie změn",
    "Potvrzená uložení pracovního prostoru.",
  ],
  overview: [
    "VÁŠ PRACOVNÍ DEN",
    "Přehled",
    "Vše důležité pro váš provoz. Na jednom místě.",
  ],
  inbox: [
    "KOMUNIKACE SE ZÁKAZNÍKY",
    "E-maily",
    "Poptávky a odpovědi přehledně na jednom místě.",
  ],
  "mail-settings": [
    "NASTAVENÍ / INTEGRACE",
    "E-mailové schránky",
    "Připojte existující schránku firmy a odpovídejte přímo z aplikace.",
  ],
  "ai-settings": [
    "NASTAVENÍ / INTEGRACE",
    "Připojení AI",
    "Asistent s přístupem k ukázkovým datům.",
  ],
  case: [
    "OD POPTÁVKY PO DORUČENÍ",
    "Detail zakázky",
    "Kalkulace, materiál a doručení v souvislostech.",
  ],
  orders: [
    "OD PŘIJETÍ PO DORUČENÍ",
    "Zakázky",
    "Zákazníci, stav přípravy a rozvoz v souvislostech.",
  ],
  inventory: [
    "SKLAD A MATERIÁL",
    "Sklad",
    "Zásoby, dostupnost a potřeby zakázek na jednom místě.",
  ],
  purchasing: [
    "NÁKUP A DODAVATELÉ",
    "Nákup",
    "Návrhy, schválení a příjem přehledně na jednom místě.",
  ],
  deliveries: [
    "LOGISTIKA A DORUČENÍ",
    "Rozvozy",
    "Ruční plánování od připravené zakázky po doručení.",
  ],
  settings: [
    "SPRÁVA PRACOVNÍHO PROSTORU",
    "Nastavení",
    "Integrace, dodavatelé a ukázková data přehledně.",
  ],
  suppliers: [
    "NASTAVENÍ / FIREMNÍ ZNALOSTI",
    "Dodavatelé",
    "Ukázkový adresář propojený s materiály a nákupem.",
  ],
} as const;
export type WorkspaceSection = keyof typeof pageCopy;
/** The same sections in a company its owner created: no samples there. */
const ownCompanyCopy: Partial<Record<WorkspaceSection, string>> = {
  "ai-settings": "Asistent nad daty vaší firmy.",
  settings: "Integrace, dodavatelé a data firmy přehledně.",
  suppliers: "Adresář dodavatelů propojený s materiály a nákupem.",
};
const navigation = [
  ["Přehled", "/"],
  ["E-maily", inboxHref()],
  ["Zakázky", "/orders"],
  ["Sklad", "/inventory"],
  ["Nákup", "/purchases"],
  ["Rozvozy", "/deliveries"],
];
export function AppShell({
  children,
  section = "overview",
  chatOpen,
  onChatToggle,
}: {
  children: ReactNode;
  section?: WorkspaceSection;
  chatOpen: boolean;
  onChatToggle: () => void;
}) {
  const cloud = useCloudStore();
  // Everything rendered from the loaded company waits for hydration, see useHydrated.
  const loaded = useHydrated() ? cloud?.snapshot : null;
  const ownCompany = loaded?.workspaceKind === "empty";
  const realMail = (loaded?.state.mailboxes ?? []).some(
    (box) => box.connection === "connected",
  );
  const companyName = cloud
    ? loaded?.workspaceName || "Pracovní prostor"
    : "Dřevo Smutný";
  const companyInitials = companyName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toLocaleUpperCase("cs");
  const settingsSection = [
    "settings",
    "company",
    "news",
    "suppliers",
    "ai-settings",
    "mail-settings",
    "history",
    "actions",
    "documents",
    "access",
    "team",
  ].includes(section);
  const activeNav =
    section === "deliveries"
      ? 5
      : section === "purchasing"
        ? 4
        : section === "inventory"
          ? 3
          : section === "case" || section === "orders"
            ? 2
            : section === "inbox"
              ? 1
              : section === "overview"
                ? 0
                : -1;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const outside = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        moreButton.current?.focus();
      }
    };
    const desktop = window.matchMedia("(min-width: 761px)");
    const resize = () => {
      if (desktop.matches) setMoreOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    desktop.addEventListener("change", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      desktop.removeEventListener("change", resize);
    };
  }, [moreOpen]);
  return (
    <>
      <a className="skip-link" href="#view">
        Přejít k obsahu
      </a>
      <aside aria-label="Pracovní prostor">
        <h2 className="brand">
          <Wordmark />
        </h2>
        <nav aria-label="Hlavní navigace">
          <div className="navlabel">PRACOVNÍ PLOCHA</div>
          {navigation.map(([label, href], i) => (
            <Link
              key={href}
              href={href}
              className={`${i === activeNav ? "active" : ""} ${i > 2 ? "desktop-nav" : ""}`}
              aria-current={i === activeNav ? "page" : undefined}
            >
              <Icon index={i} />
              <span>{label}</span>
            </Link>
          ))}
          <div className="navlabel">SPRÁVA</div>
          <Link
            className={`desktop-nav ${settingsSection ? "active" : ""}`}
            aria-current={settingsSection ? "page" : undefined}
            href="/settings"
          >
            <Icon index={8} />
            <span>Nastavení</span>
          </Link>
          <div className="mobile-more" ref={moreRef}>
            <Button
              ref={moreButton}
              className={moreOpen ? "active" : ""}
              aria-expanded={moreOpen}
              aria-controls="more-navigation"
              onClick={() => setMoreOpen(!moreOpen)}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <circle cx="5" cy="12" r="1" />
                <circle cx="12" cy="12" r="1" />
                <circle cx="19" cy="12" r="1" />
              </svg>
              <span>Další</span>
            </Button>
            {moreOpen && (
              <div id="more-navigation" className="more-navigation">
                {[
                  ...navigation
                    .slice(3)
                    .map(([label, href], i) => ({ label, href, icon: i + 3 })),
                  {
                    label: "Nastavení",
                    href: "/settings",
                    icon: 8,
                  },
                ].map((item) => (
                  <Link key={item.href} href={item.href}>
                    <Icon index={item.icon} />
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </nav>
        <div className="workspace">
          <div className="avatar" aria-hidden="true">
            {companyInitials}
          </div>
          <div>
            {cloud ? (
              <Link
                className="company-switch"
                href="/settings/team"
                aria-label={`Přepnout firmu: ${companyName}`}
              >
                <span>{companyName}</span>
                <span aria-hidden="true">⌄</span>
              </Link>
            ) : (
              <b>{companyName}</b>
            )}
            <small>
              {cloud
                ? ownCompany
                  ? "Vlastní firma"
                  : "Demo firma"
                : "Ukázková firma"}
            </small>
          </div>
          <span className="workspace-dot" aria-hidden="true" />
        </div>
      </aside>
      <main>
        <div className="topbar">
          <div>
            <span className="breadcrumb-prefix">Pracovní prostor / </span>
            {cloud ? (
              <Link
                className="company-switch"
                href="/settings/team"
                aria-label={`Přepnout firmu: ${companyName}`}
              >
                <span>{companyName}</span>
                <span aria-hidden="true">⌄</span>
              </Link>
            ) : (
              <b>{companyName}</b>
            )}
          </div>
          <div className="top-actions">
            {(!cloud || (loaded && !ownCompany)) && (
              <span className="demo">Demo prostředí</span>
            )}
            <Button
              primary
              onClick={onChatToggle}
              aria-expanded={chatOpen}
              aria-controls="chatPanel"
            >
              ✦ AI asistent
            </Button>
            <AccountMenu />
          </div>
        </div>
        <header className="page-heading">
          <div>
            <div className="eyebrow">{pageCopy[section][0]}</div>
            <h1 id={section === "case" ? "title" : undefined}>
              {pageCopy[section][1]}
            </h1>
            <p>
              {(ownCompany && ownCompanyCopy[section]) || pageCopy[section][2]}
            </p>
          </div>
          <Link
            className="button heading-action"
            href={section === "overview" ? inboxHref() : "/"}
          >
            {section === "overview" ? "Otevřít e-maily" : "Zpět na přehled"}{" "}
            <span aria-hidden="true">↗</span>
          </Link>
        </header>
        {children}
        <footer>
          <span className="footer-dot" aria-hidden="true" />
          {!cloud
            ? "Pouze ukázková data · Žádné skutečné e-maily, objednávky ani API požadavky nejsou odesílány."
            : !loaded
              ? "Načítání pracovního prostoru…"
              : ownCompany
                ? "Vlastní firma · E-mail odejde jen po vašem potvrzení · Dodavatelům nic neposíláme."
                : realMail
                  ? "Ukázková firma · E-mail z připojené schránky odejde jen po vašem potvrzení · Nákup je simulovaný."
                  : "Pouze fiktivní obchodní data · Ukládání v soukromé ukázkové firmě · E-maily a nákup jsou simulované."}
        </footer>
      </main>
    </>
  );
}
