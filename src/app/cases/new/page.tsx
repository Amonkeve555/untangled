import { Suspense } from "react";
import { Workspace } from "@/features/dashboard/workspace";
export default function NewInquiryPage() {
  return (
    <Suspense fallback={<main>Načítání formuláře…</main>}>
      <Workspace section="inquiry" />
    </Suspense>
  );
}
