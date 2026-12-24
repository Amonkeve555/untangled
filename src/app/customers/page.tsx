import { Suspense } from "react";
import { Workspace } from "@/features/dashboard/workspace";
export default function CustomersPage() {
  return (
    <Suspense fallback={<main>Načítání zákazníků…</main>}>
      <Workspace section="customers" />
    </Suspense>
  );
}
