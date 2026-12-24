import type { TeamContext } from "@/domain/workspace-access";
import { demoSchema, type DemoState } from "./schema";
import type { InventoryCommand } from "@/domain/inventory";
import type { PurchaseCommand } from "@/domain/purchasing";
import type { DeliveryCommand } from "@/domain/deliveries";
import type { OrderCommand } from "@/domain/orders";
import type { SettingsCommand } from "@/domain/settings";
import type { CatalogCommand } from "@/domain/catalog";
import type { AssistantCommand } from "@/domain/assistant";
import type { CaseCommand } from "@/domain/cases";
import type { MailCommand } from "@/domain/mail-sync";
import {
  applyPatch,
  applyTopLevelChanges,
  diffState,
  stateChecksum,
  type StatePatch,
} from "./state-changes";

// Header name shared with src/server/demo/command-handler.ts (server-only module).
const changesHeader = "x-business-hub-changes";
const canMergeChanges = () => !!globalThis.crypto?.subtle;
export type CloudSnapshot = {
  selectionVersion?: number;
  role?: "owner" | "operator" | "viewer";
  workspaceName?: string;
  workspaceKind?: "demo" | "empty";
  tenantId: string;
  revision: number;
  state: DemoState;
};
export type SaveResult = { state: DemoState | null; error: string | null };
/** The change itself was refused before anything was sent to the server. */
class RefusedChange extends Error {
  constructor(reason: unknown) {
    super(
      reason instanceof Error && !("issues" in reason)
        ? reason.message
        : "Změnu nejde uložit, některý údaj není platný.",
    );
  }
}

/** One store per mounted session. Never cached in browser storage or shared across users. */
export class CloudStore {
  snapshot: CloudSnapshot | null = null;
  error: string | null = null;
  pending = 0;
  failedWrite = false;
  private loaded = false;
  acceptAccess(context: TeamContext) {
    if (
      !this.snapshot ||
      this.snapshot.tenantId !== context.scope.tenantId ||
      this.snapshot.selectionVersion !== context.scope.selectionVersion
    )
      return;
    if (!context.role) {
      this.snapshot = null;
      this.error = "Přístup do firmy byl odebrán.";
    } else
      this.snapshot = {
        ...this.snapshot,
        role: context.role,
        workspaceName: context.name ?? "Pracovní prostor",
      };
    this.notify();
  }
  async flush() {
    await this.queue;
    return !this.failedWrite;
  }
  /**
   * Background mail check while the app is open. Runs only when nothing else is
   * waiting or failed, for roles that may sync, and only with a connected mailbox.
   */
  autoSyncMail() {
    const snapshot = this.snapshot;
    if (
      !snapshot ||
      this.error ||
      this.failedWrite ||
      this.pending > 0 ||
      (snapshot.role !== undefined &&
        snapshot.role !== "owner" &&
        snapshot.role !== "operator") ||
      !(snapshot.state.mailboxes ?? []).some(
        (box) => box.connection === "connected",
      )
    )
      return null;
    return this.executeMail({ kind: "mail-sync" });
  }
  allowDiscardAndLeave() {
    this.failedWrite = false;
  }
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private fetcher: typeof fetch = (...args) => fetch(...args),
    private notify = () => {},
  ) {}
  /**
   * The state a successful response describes, merged onto `base` when the server sent
   * only changes. null: the merged result does not match the server checksum.
   */
  private async resultState(
    base: DemoState,
    result: {
      state?: unknown;
      patch?: StatePatch;
      changes?: Record<string, unknown>;
      removed?: unknown;
      checksum?: unknown;
    },
  ): Promise<DemoState | null | undefined> {
    let next: DemoState;
    if (result.patch && typeof result.patch === "object")
      next = demoSchema.parse(applyPatch(base, result.patch));
    else if (result.changes && typeof result.changes === "object")
      next = demoSchema.parse(
        applyTopLevelChanges(base, {
          changes: result.changes,
          removed: Array.isArray(result.removed) ? result.removed : [],
        }),
      );
    else
      return result.state === undefined
        ? undefined
        : demoSchema.parse(result.state);
    return (await stateChecksum(next)) === result.checksum ? next : null;
  }
  private async postMail(payload: string, files: File[]) {
    let body: string | FormData = payload;
    if (files.length) {
      body = new FormData();
      body.set("request", payload);
      for (const file of files) body.append("files", file);
    }
    const response = await this.fetcher("/api/mail", {
      method: "POST",
      signal: AbortSignal.timeout(65000),
      headers: {
        ...(files.length ? {} : { "Content-Type": "application/json" }),
        // The answer then carries only the changed rows, not the whole company.
        ...(canMergeChanges() ? { [changesHeader]: "2" } : {}),
      },
      body,
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  }
  /** Reloads the latest saved data of the same company; false if that is not possible. */
  private async refresh() {
    const current = this.snapshot;
    if (!current) return false;
    try {
      const response = await this.fetcher("/api/workspace", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return false;
      const data = await response.json();
      if (
        data.tenantId !== current.tenantId ||
        data.selectionVersion !== current.selectionVersion ||
        !Number.isSafeInteger(data.revision) ||
        data.revision <= current.revision
      )
        return false;
      this.snapshot = { ...data, state: demoSchema.parse(data.state) };
      this.notify();
      return true;
    } catch {
      return false;
    }
  }
  async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const response = await this.fetcher("/api/workspace", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok)
        throw new Error(
          response.status === 401
            ? "Přihlaste se znovu."
            : "Cloudová data nelze načíst. Obnovte stránku.",
        );
      const data = await response.json();
      if (
        !Number.isSafeInteger(data.revision) ||
        data.revision < 0 ||
        typeof data.tenantId !== "string"
      )
        throw new Error("Neplatná cloudová data.");
      this.snapshot = { ...data, state: demoSchema.parse(data.state) };
      this.error = null;
    } catch (error) {
      this.error =
        error instanceof Error ? error.message : "Data nelze načíst.";
    }
    this.notify();
  }
  executeAssistant(command: AssistantCommand) {
    return this.update((state) => state, command);
  }
  executeCase(command: CaseCommand) {
    return this.update((state) => state, command);
  }
  executeInventory(command: InventoryCommand) {
    return this.update((state) => state, command);
  }
  executePurchase(command: PurchaseCommand) {
    return this.update((state) => state, command);
  }
  executeDelivery(command: DeliveryCommand) {
    return this.update((state) => state, command);
  }
  executeOrder(command: OrderCommand) {
    return this.update((state) => state, command);
  }
  executeCatalog(command: CatalogCommand) {
    return this.update((state) => state, command);
  }
  executeSettings(command: SettingsCommand) {
    return this.update((state) => state, command);
  }
  update(
    command: (state: DemoState) => DemoState,
    demoCommand?:
      | AssistantCommand
      | CaseCommand
      | InventoryCommand
      | PurchaseCommand
      | DeliveryCommand
      | SettingsCommand
      | CatalogCommand
      | OrderCommand,
  ): Promise<SaveResult> {
    this.pending++;
    this.notify();
    const task = this.queue.then(async (): Promise<SaveResult> => {
      if (!this.snapshot || this.error)
        return {
          state: null,
          error: this.error ?? "Data ještě nejsou načtena.",
        };
      if (
        this.snapshot.role === "viewer" ||
        (demoCommand?.kind === "demo-reset" &&
          this.snapshot.role &&
          this.snapshot.role !== "owner")
      )
        return { state: null, error: "Pro tuto změnu nemáte oprávnění." };
      try {
        // The change is applied to the latest data on every attempt.
        let state = this.snapshot.state;
        let sentPatch = false;
        const send = async (snapshot: CloudSnapshot) => {
          const scope = snapshot.selectionVersion
            ? {
                tenantId: snapshot.tenantId,
                selectionVersion: snapshot.selectionVersion,
              }
            : undefined;
          try {
            state = demoSchema.parse(command(structuredClone(snapshot.state)));
          } catch (error) {
            throw new RefusedChange(error);
          }
          // Small edits (one e-mail marked read, a draft) send only the changed rows.
          sentPatch = !demoCommand && canMergeChanges();
          const body = demoCommand
            ? { revision: snapshot.revision, command: demoCommand, scope }
            : sentPatch
              ? {
                  revision: snapshot.revision,
                  patch: diffState(snapshot.state, state),
                  checksum: await stateChecksum(state),
                  scope,
                }
              : { revision: snapshot.revision, state, scope };
          return this.fetcher(
            demoCommand
              ? demoCommand.kind.startsWith("assistant-")
                ? "/api/assistant"
                : demoCommand.kind === "replenish"
                  ? "/api/inventory"
                  : demoCommand.kind.startsWith("catalog-")
                    ? "/api/catalog"
                    : demoCommand.kind.startsWith("purchase-")
                      ? "/api/purchases"
                      : /^(delivery|run|stop|vehicle)-/.test(demoCommand.kind)
                        ? "/api/deliveries"
                        : demoCommand.kind.startsWith("order-")
                          ? "/api/orders"
                          : demoCommand.kind === "demo-reset"
                            ? "/api/settings"
                            : "/api/cases"
              : "/api/workspace",
            {
              method: demoCommand ? "POST" : "PUT",
              signal: AbortSignal.timeout(15000),
              headers: {
                "Content-Type": "application/json",
                // The answer then carries only the changed rows of the state.
                ...(canMergeChanges() ? { [changesHeader]: "2" } : {}),
              },
              body: JSON.stringify(body),
            },
          );
        };
        let response = await send(this.snapshot);
        // Another window saved first: apply the same change to its newer data once.
        if (response.status === 409 && (await this.refresh()))
          response = await send(this.snapshot);
        if (!response.ok) {
          if (demoCommand && [400, 404].includes(response.status)) {
            const data = await response.json();
            return {
              state: null,
              error:
                typeof data.error === "string"
                  ? data.error
                  : "Zkontrolujte zadané údaje.",
            };
          }
          this.failedWrite = true;
          this.error =
            response.status === 409
              ? "Data se změnila v jiném okně. Zkopírujte rozepsaný text a obnovte stránku."
              : "Uložení se nepodařilo potvrdit. Zkopírujte rozepsaný text a obnovte stránku.";
          this.notify();
          return { state: null, error: this.error };
        }
        const result = await response.json();
        if (
          result.revision !== this.snapshot.revision + 1 &&
          // A command that changed nothing keeps the revision.
          !(
            (result.changes || result.patch) &&
            result.revision === this.snapshot.revision
          )
        )
          throw new Error("Neplatná verze uložených dat.");
        // Command answers describe changes to the stored data; workspace saves
        // describe changes to what this window sent.
        const merged = await this.resultState(
          demoCommand ? this.snapshot.state : state,
          result,
        );
        // Never keep a merged state that differs from what the server saved.
        if (merged === null) {
          this.loaded = false;
          await this.load();
          return this.error
            ? { state: null, error: this.error }
            : { state: this.snapshot!.state, error: null };
        }
        const next = merged ?? state;
        this.snapshot = {
          ...this.snapshot,
          revision: result.revision,
          state: next,
        };
        this.notify();
        return { state: this.snapshot.state, error: null };
      } catch (error) {
        // Nothing was sent, so the saved data and this window still agree: report it only.
        if (error instanceof RefusedChange)
          return { state: null, error: error.message };
        this.failedWrite = true;
        this.error =
          error instanceof Error ? error.message : "Data se nepodařilo uložit.";
        this.notify();
        return { state: null, error: this.error };
      }
    });
    const completion = task.finally(() => {
      this.pending--;
      this.notify();
    });
    this.queue = completion;
    return completion;
  }
  /**
   * Mailbox commands talk to the mail server, so they get a longer timeout. Their errors
   * (wrong password, server down) are shown to the user without locking the workspace.
   */
  executeMail(
    command: MailCommand,
    /** Files sent with a reply; listed in the command, uploaded in the same request. */
    files: File[] = [],
  ): Promise<SaveResult & { report: Record<string, unknown> }> {
    this.pending++;
    this.notify();
    const task = this.queue.then(async () => {
      if (!this.snapshot || this.error)
        return {
          state: null,
          error: this.error ?? "Data ještě nejsou načtena.",
          report: {},
        };
      try {
        const payload = JSON.stringify({
          revision: this.snapshot.revision,
          command,
          scope: this.snapshot.selectionVersion
            ? {
                tenantId: this.snapshot.tenantId,
                selectionVersion: this.snapshot.selectionVersion,
              }
            : undefined,
        });
        let { response, data } = await this.postMail(payload, files);
        // Another window saved first (e.g. its own mail check). Mail commands are
        // re-checked by the server against the latest data, so load it and try
        // once more. A reply send is never retried: it was reviewed on this data.
        if (
          response.status === 409 &&
          command.kind !== "mail-send" &&
          command.kind !== "mail-notice"
        ) {
          if (await this.refresh()) {
            ({ response, data } = await this.postMail(
              JSON.stringify({
                ...JSON.parse(payload),
                revision: this.snapshot.revision,
              }),
              files,
            ));
          }
        }
        if (!response.ok)
          return {
            state: null,
            error:
              response.status === 409
                ? "Data se změnila v jiném okně. Obnovte stránku."
                : typeof data.error === "string"
                  ? data.error
                  : "Akci se nepodařilo dokončit.",
            report: {},
          };
        // Same revision: the command changed nothing (e.g. no new mail).
        if (
          data.revision !== this.snapshot.revision + 1 &&
          data.revision !== this.snapshot.revision
        )
          throw new Error("Neplatná verze uložených dat.");
        const {
          state: _state,
          patch: _patch,
          changes: _changes,
          removed: _removed,
          checksum: _checksum,
          revision,
          error,
          ...report
        } = data;
        void [_state, _patch, _changes, _removed, _checksum];
        const merged = await this.resultState(this.snapshot.state, data);
        if (!merged) {
          // The merged result does not match what the server saved: load it.
          if (!(await this.refresh()))
            throw new Error("Neplatná verze uložených dat.");
        } else
          this.snapshot = {
            ...this.snapshot,
            revision,
            state: merged,
          };
        this.notify();
        return {
          state: this.snapshot.state,
          error: typeof error === "string" ? error : null,
          report,
        };
      } catch (error) {
        return {
          state: null,
          error:
            error instanceof Error && error.name === "TimeoutError"
              ? "Schránka neodpověděla včas. Zkuste to znovu."
              : "Akci se nepodařilo dokončit. Obnovte stránku.",
          report: {},
        };
      }
    });
    const completion = task.finally(() => {
      this.pending--;
      this.notify();
    });
    this.queue = completion;
    return completion;
  }
}
