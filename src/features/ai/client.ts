"use client";
import { useEffect, useRef, useState } from "react";
import type { QuoteProposal } from "@/domain/quote-proposal";
export interface AiStatus {
  enabled: boolean;
  provider: string;
  configured: boolean;
  reason: string;
  mode?: "local" | "hosted";
}
export type AiRequest =
  | { task: "chat"; question: string }
  | { task: "reply"; mailId: string }
  | { task: "quote"; quoteId: string };
export function useAiConnection() {
  const [status, setStatus] = useState<AiStatus | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/ai", { signal: abort.signal })
      .then((response) => response.json())
      .then(setStatus)
      .catch(() => {
        if (!abort.signal.aborted)
          setError("Stav připojení AI se nepodařilo načíst.");
      });
    return () => {
      abort.abort();
      controller.current?.abort();
    };
  }, []);
  const send = async <Answer>(
    payload: AiRequest,
    read: (data: Record<string, unknown>) => Answer | null,
  ): Promise<Answer | null> => {
    if (controller.current) return null;
    const abort = new AbortController();
    controller.current = abort;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: abort.signal,
      });
      const data = await response.json();
      const answer = response.ok ? read(data) : null;
      if (answer === null)
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "AI není dostupná. Zkuste to později.",
        );
      return answer;
    } catch (reason) {
      if (!abort.signal.aborted)
        setError(
          reason instanceof Error ? reason.message : "AI není dostupná.",
        );
      return null;
    } finally {
      controller.current = null;
      setPending(false);
    }
  };
  const request = (payload: Exclude<AiRequest, { task: "quote" }>) =>
    send(payload, ({ answer }) => (typeof answer === "string" ? answer : null));
  /** Lines for a calculation from the customer's messages, checked by the server. */
  const propose = (quoteId: string) =>
    send({ task: "quote", quoteId }, ({ proposal }) =>
      proposal && typeof proposal === "object"
        ? (proposal as QuoteProposal)
        : null,
    );
  return { status, pending, error, request, propose };
}
