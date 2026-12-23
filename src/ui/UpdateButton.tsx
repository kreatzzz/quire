import { advanceUpdate, updateLabel, useUpdates } from "../updates";

// Shown only when there is a new version. `className` sets the look for where it sits.
export function UpdateButton({ className }: { className: string }) {
  const updates = useUpdates();
  const label = updateLabel(updates);
  if (!label) return null;
  return (
    <button
      type="button"
      onClick={() => void advanceUpdate()}
      disabled={updates.step === "downloading" || updates.step === "installing"}
      title={`Quire ${updates.version}`}
      className={`tabular font-medium transition-transform active:scale-[0.97] disabled:pointer-events-none ${className}`}
    >
      {label}
    </button>
  );
}
