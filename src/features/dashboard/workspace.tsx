"use client";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { AppShell, type WorkspaceSection } from "@/components/app-shell";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { Orders } from "@/features/orders/orders";
import { Today } from "./today";
import { Pipeline } from "./pipeline";
import { Week } from "./week";
import { Inbox } from "@/features/inbox/inbox";
import { AiSettings } from "@/features/ai/settings";
import { MailSettings } from "@/features/mail/mail-settings";
import { Assistant } from "./assistant";
import { Settings } from "@/features/settings/settings";
import { Suppliers } from "@/features/settings/suppliers";
import { Deliveries } from "@/features/deliveries/deliveries";
import { Purchasing } from "@/features/purchasing/purchasing";
import { Inventory } from "@/features/inventory/inventory";
import { CaseWorkspace } from "@/features/cases/case-workspace";
import { TeamSettings } from "@/features/settings/team";
import { roleLabels } from "@/domain/workspace-access";
import { ActionSettings } from "@/features/settings/actions";
import { WorkspaceHistory } from "@/features/settings/history";
import { CompanyDocuments } from "@/features/settings/documents";
import { AccessReviewSettings } from "@/features/settings/access-review";
import { CompanySettings } from "@/features/settings/company";
import { Customers } from "@/features/customers/customers";
import { NewInquiry } from "@/features/cases/inquiry";
// The texts grow with every release and few people open them.
const News = dynamic(() =>
  import("@/features/settings/news").then((module) => module.News),
);
export function Workspace({
  section = "overview",
  quoteId,
  orderId,
  recordId,
}: {
  section?: WorkspaceSection;
  quoteId?: string;
  orderId?: string;
  /** Any record of the customer to show. */
  recordId?: string;
}) {
  const repository = useDemoRepository();
  const params = useSearchParams(),
    router = useRouter();
  const view = params.get("view"),
    pipeline = view === "pipeline",
    week = view === "week";
  const rawStage = params.get("stage") ?? "all";
  const stage = /^[0-6]$/.test(rawStage) ? rawStage : "all";
  const [chatOpen, setChatOpen] = useState(false),
    [saveError, setSaveError] = useState<string | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const openChat = () => {
    previousFocus.current = document.activeElement as HTMLElement;
    setChatOpen(true);
  };
  const closeChat = () => {
    (document.getElementById("chatPanel") as HTMLDialogElement | null)?.close();
    setChatOpen(false);
    previousFocus.current?.focus();
  };
  const onPipeline = (stage = "all") =>
    router.push(`/?view=pipeline${stage === "all" ? "" : `&stage=${stage}`}`, {
      scroll: false,
    });
  return (
    <div className={`workspace-root${chatOpen ? " chat-open" : ""}`}>
      <div className="workspace-background">
        <AppShell
          section={section}
          chatOpen={chatOpen}
          onChatToggle={() => (chatOpen ? closeChat() : openChat())}
        >
          {repository.cloud && (
            <div className="cloud-session">
              <small>
                {repository.workspaceName ??
                  (repository.workspaceKind === "empty"
                    ? "Vlastní firma"
                    : "Soukromá ukázková firma")}{" "}
                ·{" "}
                {repository.role
                  ? roleLabels[repository.role]
                  : "cloudové ukládání"}
              </small>
            </div>
          )}
          <div id="notice" role="status">
            {(repository.error || saveError || params.has("authError")) && (
              <div className="notice">
                {saveError ||
                  repository.error ||
                  "Odhlášení se nepodařilo. Zkuste to znovu."}
              </div>
            )}
          </div>
          <div
            id="view"
            tabIndex={-1}
            className="motion"
            key={
              section === "overview"
                ? pipeline
                  ? "pipeline"
                  : week
                    ? "week"
                    : "today"
                : section
            }
          >
            {section === "team" ? (
              <TeamSettings />
            ) : !repository.ready && repository.cloud ? (
              <div className="card" role="status">
                {repository.error
                  ? "Cloudová data nejsou dostupná. Obnovte stránku."
                  : "Načítání pracovního prostoru…"}
              </div>
            ) : section === "orders" ? (
              <Orders orderId={orderId} />
            ) : section === "settings" ? (
              <Settings />
            ) : section === "company" ? (
              <CompanySettings />
            ) : section === "news" ? (
              <News />
            ) : section === "actions" ? (
              <ActionSettings />
            ) : section === "access" ? (
              <AccessReviewSettings />
            ) : section === "documents" ? (
              <CompanyDocuments />
            ) : section === "history" ? (
              <WorkspaceHistory />
            ) : section === "suppliers" ? (
              <Suppliers />
            ) : section === "deliveries" ? (
              <Deliveries />
            ) : section === "purchasing" ? (
              <Purchasing />
            ) : section === "inventory" ? (
              <Inventory />
            ) : section === "case" ? (
              <CaseWorkspace quoteId={quoteId} />
            ) : section === "inquiry" ? (
              <NewInquiry />
            ) : section === "customers" ? (
              <Customers recordId={recordId} />
            ) : section === "inbox" ? (
              <Inbox />
            ) : section === "mail-settings" ? (
              <MailSettings />
            ) : section === "ai-settings" ? (
              <AiSettings />
            ) : (
              <>
                <div className="overview-switch">
                  <Button
                    primary={!pipeline && !week}
                    aria-pressed={!pipeline && !week}
                    onClick={() => router.push("/", { scroll: false })}
                  >
                    Dnes
                  </Button>
                  <Button
                    primary={week}
                    aria-pressed={week}
                    onClick={() =>
                      router.push("/?view=week", { scroll: false })
                    }
                  >
                    Týden
                  </Button>
                  <Button
                    primary={pipeline}
                    aria-pressed={pipeline}
                    onClick={() => onPipeline()}
                  >
                    Průběh zakázek
                  </Button>
                </div>
                {pipeline ? (
                  <Pipeline
                    state={repository.state}
                    stage={stage}
                    onStage={onPipeline}
                  />
                ) : week ? (
                  <Week state={repository.state} from={params.get("from")} />
                ) : (
                  <Today state={repository.state} onPipeline={onPipeline} />
                )}
              </>
            )}
          </div>
        </AppShell>
      </div>
      {chatOpen && (
        <Assistant
          state={repository.state}
          onError={setSaveError}
          onClose={closeChat}
        />
      )}
    </div>
  );
}
