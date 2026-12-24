import { Suspense } from "react";
import { Workspace } from "@/features/dashboard/workspace";
export default function CompanyPage() {
  return (
    <Suspense fallback={<main>Načítání údajů firmy…</main>}>
      <Workspace section="company" />
    </Suspense>
  );
}
