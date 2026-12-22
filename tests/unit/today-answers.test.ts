import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoState, demoSchema } from "../../src/demo/schema";
import { answerDemoQuestion } from "../../src/domain/assistant";
import { workspaceContext } from "../../src/server/ai/context";

test("the assistant and the hosted AI context name the dashboard's own tasks", () => {
  const today = "2026-12-22";
  const state = demoSchema.parse({
    ...createDemoState(),
    mails: [
      {
        id: "imap-1",
        from: "Karel Veselý <karel@example.invalid>",
        provider: "Gmail",
        subject: "Dubové fošny",
        body: "",
        draft: "",
        receivedAt: "2026-12-16T08:00:00.000Z",
        read: true,
        inquiry: true,
      },
      ...createDemoState().mails,
    ],
  });
  const { a } = answerDemoQuestion("Co dnes vyžaduje pozornost?", state, today);
  assert.match(
    a,
    /^Nevyřízené e-maily: 4\n• Karel Veselý – Dubové fošny \(čeká 6 dní\)\n/,
  );
  assert.match(a, /• a další: 1/);
  assert.match(a, /Zakázky čekající na váš krok: 3\n• Zařadit do trasy: /);
  assert.match(a, /Dnešní rozvoz: žádný\./);
  const context = JSON.parse(workspaceContext(state, today));
  assert.equal(context.today.date, today);
  assert.equal(context.today.mailToHandle[0].waitingDays, 6);
  assert.equal(context.today.nextSteps[0].step, "Zařadit do trasy");
});
