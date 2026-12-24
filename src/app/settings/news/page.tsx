import { Suspense } from "react";
import { Workspace } from "@/features/dashboard/workspace";
export default function NewsPage() {
  return (
    <Suspense fallback={<main>Načítání novinek…</main>}>
      <Workspace section="news" />
    </Suspense>
  );
}
