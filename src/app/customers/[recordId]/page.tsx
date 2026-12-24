import { Suspense } from "react";
import { Workspace } from "@/features/dashboard/workspace";
export default async function CustomerPage({
  params,
}: {
  params: Promise<{ recordId: string }>;
}) {
  const { recordId } = await params;
  return (
    <Suspense fallback={<main>Načítání zákazníka…</main>}>
      <Workspace section="customers" recordId={recordId} />
    </Suspense>
  );
}
