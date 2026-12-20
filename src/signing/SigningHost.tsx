import { lazy, Suspense } from "react";
import { useSigning } from "./state";

// The signing sheets load only when one opens.
const SigningSheets = lazy(() => import("./SigningSheets"));

export function SigningHost() {
  const open = useSigning((s) => s.sheet !== null || s.placing !== null);
  return open ? (
    <Suspense fallback={null}>
      <SigningSheets />
    </Suspense>
  ) : null;
}
