"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository, useOwnCompany } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { firstSteps, firstStepsVisible } from "@/domain/first-steps";

/** Guides the owner of a new company to its first offer; hidden for good on request. */
export function FirstSteps({ state }: { state: DemoState }) {
  const repository = useDemoRepository();
  const ownCompany = useOwnCompany();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!ownCompany || repository.role !== "owner" || !firstStepsVisible(state))
    return null;
  const steps = firstSteps(state);
  const next = steps.findIndex((step) => !step.done);
  const hide = async () => {
    setBusy(true);
    const result = await repository.update((current) => ({
      ...current,
      firstStepsHidden: true,
    }));
    setBusy(false);
    setError(result.error ?? "");
  };
  return (
    <Card className="first-steps">
      <div className="section-heading">
        <div>
          <div className="eyebrow">ZAČÍNÁME</div>
          <h2 className="card-heading">První kroky k první nabídce</h2>
          <p>
            Hotovo {steps.filter((step) => step.done).length} z {steps.length}.
          </p>
        </div>
        <Button
          className="quiet-button"
          disabled={busy || !!repository.error}
          onClick={() => void hide()}
        >
          Skrýt
        </Button>
      </div>
      <ol>
        {steps.map((step, index) => (
          <li
            key={step.title}
            className={step.done ? "done" : index === next ? "next" : ""}
          >
            <span className="first-step-mark" aria-hidden="true">
              {step.done ? "✓" : index + 1}
            </span>
            <span>
              {step.done ? (
                <strong>
                  {step.title}
                  <span className="sr-only"> – hotovo</span>
                </strong>
              ) : (
                <Link href={step.href}>{step.title}</Link>
              )}
              <small>{step.note}</small>
            </span>
          </li>
        ))}
      </ol>
      {error && (
        <p className="case-error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
