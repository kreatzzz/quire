import { lazy, Suspense } from "react";

// The Compare panel and its diff code load on first use.
const ComparePanel = lazy(() => import("./ComparePanel"));

export function ComparePanelHost() {
  return (
    <Suspense fallback={null}>
      <ComparePanel />
    </Suspense>
  );
}
