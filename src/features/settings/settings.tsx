"use client";
import Link from "next/link";
import { Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { useAiConnection } from "@/features/ai/client";
import { integrations } from "@/domain/settings";
import { ResetDemo } from "./reset-demo";
export function Settings() {
  const repository = useDemoRepository(),
    ai = useAiConnection();
  return (
    <section
      className="settings-workspace"
      aria-label="Nastavení pracovního prostoru"
    >
      <div className="settings-hero">
        <div>
          <div className="eyebrow">VŠE KOLEM PRACOVNÍHO PROSTORU</div>
          <h2>Propojení a firemní přehled</h2>
          <p>
            {repository.workspaceKind === "empty"
              ? "Přehled služeb, dodavatelů a dat firmy na jednom místě."
              : "Přehled služeb, dodavatelů a ukázkových dat na jednom místě."}
          </p>
        </div>
        <span className="settings-demo">
          {repository.workspaceKind === "empty"
            ? "Vlastní firma"
            : "Fiktivní prostředí"}
        </span>
      </div>
      <div className="settings-shortcuts">
        <Card>
          <div className="eyebrow">PRACOVNÍ PROSTŘEDÍ</div>
          <h3>
            {repository.cloud
              ? (repository.workspaceName ??
                (repository.workspaceKind === "empty"
                  ? "Vlastní firma"
                  : "Soukromá ukázková firma"))
              : "Ukázka Dřevo Smutný"}
          </h3>
          <p className="settings-muted">
            {repository.cloud
              ? repository.workspaceKind === "empty"
                ? "Data vaší firmy vidí jen její členové. Kdo co smí, nastavíte ve Firma a tým."
                : "Fiktivní obchodní data se ukládají do vašeho pracovního prostoru po přihlášení."
              : "Fiktivní data zůstávají v tomto prohlížeči. Pro přehled prototypu není potřeba připojovat žádné služby."}
          </p>
          <div className="settings-links">
            <Link className="button" href="/settings/company">
              Údaje firmy ↗
            </Link>
            <Link className="button" href="/welcome">
              Úvodní stránka a účet ↗
            </Link>
            {repository.cloud && (
              <Link className="button" href="/settings/actions">
                Schvalování a fronta ↗
              </Link>
            )}
            {repository.cloud && (
              <Link className="button" href="/settings/documents">
                Dokumenty firmy ↗
              </Link>
            )}
            {repository.cloud && repository.role === "owner" && (
              <Link className="button" href="/settings/access">
                Přístupy a uchovávání dat ↗
              </Link>
            )}
            {repository.cloud && (
              <Link className="button" href="/settings/team">
                Firma a tým ↗
              </Link>
            )}
            {repository.cloud && (
              <Link className="button" href="/settings/history">
                Historie změn ↗
              </Link>
            )}
            <Link className="button" href="/settings/news">
              Co je nového ve verzi {process.env.APP_VERSION} ↗
            </Link>
          </div>
        </Card>
        <Card>
          <div className="eyebrow">FIREMNÍ ZNALOSTI</div>
          <h3>Dodavatelé a materiály</h3>
          <p className="settings-muted">
            {repository.workspaceKind === "empty"
              ? "Dodavatelé vaší firmy, jejich sortiment a související nákupní návrhy."
              : "Dva fiktivní dodavatelé, jejich sortiment a související nákupní návrhy."}
          </p>
          <Link className="button" href="/settings/suppliers">
            Otevřít adresář dodavatelů ↗
          </Link>
        </Card>
      </div>
      <div className="settings-section-heading">
        <div>
          <h3>Integrace</h3>
          <p className="settings-muted">
            Co už je připojené a co teprve přijde.
          </p>
        </div>
        <span className="settings-muted">{integrations.length} služeb</span>
      </div>
      <div className="settings-integration-grid">
        {integrations.map((integration) => (
          <Card key={integration.id} className="settings-integration">
            <div className="settings-card-heading">
              <span className="settings-category">{integration.category}</span>
              <span className="settings-badge">
                {integration.id === "mail" || integration.id === "mapy"
                  ? "Dostupné"
                  : integration.id !== "ai"
                    ? "Nepřipojeno"
                    : !ai.status
                      ? ai.error
                        ? "Stav není dostupný"
                        : "Ověřuji stav…"
                      : ai.status.enabled
                        ? ai.status.mode === "hosted"
                          ? "Zapnuto"
                          : "Místní AI ukázka aktivní"
                        : "Živé připojení vypnuté"}
              </span>
            </div>
            <h4>{integration.name}</h4>
            <p className="settings-muted">{integration.description}</p>
            <details>
              <summary>Podrobnosti připojení</summary>
              <p>{integration.detail}</p>
              <Link className="button" href={integration.href}>
                {integration.label} ↗
              </Link>
            </details>
          </Card>
        ))}
      </div>
      <ResetDemo />
    </section>
  );
}
