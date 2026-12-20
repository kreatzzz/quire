import { lazy, Suspense } from "react";
import { usePwa } from "../pwa";

// The sheet itself loads only when someone opens it.
const DefaultAppSheet = lazy(() => import("./DefaultAppSheet"));

export function AppSheetHost() {
  const { open } = usePwa();
  return open ? (
    <Suspense fallback={null}>
      <DefaultAppSheet />
    </Suspense>
  ) : null;
}
