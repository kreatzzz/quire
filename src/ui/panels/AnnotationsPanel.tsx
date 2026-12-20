import { lazy, Suspense } from "react";

// Comment threads, filters and XFDF load when the panel first opens.
const CommentsPanel = lazy(() => import("../../markup/CommentsPanel"));

export function AnnotationsPanel() {
  return (
    <Suspense fallback={null}>
      <CommentsPanel />
    </Suspense>
  );
}
