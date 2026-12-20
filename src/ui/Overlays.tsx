import { useState } from "react";
import { unlock } from "../actions";
import { useStore } from "../store";

export function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div
      role="status"
      key={toast.text}
      className="glass animate-rise pointer-events-none fixed bottom-20 left-1/2 z-50 flex h-10 -translate-x-1/2 items-center gap-2 rounded-full px-4 text-[13px] font-medium text-ink"
    >
      {toast.text}
    </div>
  );
}

export function PasswordPrompt() {
  const name = useStore((s) => s.fileName);
  const [pw, setPw] = useState("");
  return (
    <div className="grid h-full place-items-center">
      <form
        className="glass animate-rise flex w-[320px] flex-col items-center rounded-[22px] p-6 text-center"
        onSubmit={(e) => {
          e.preventDefault();
          void unlock(pw);
        }}
      >
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Password required</h2>
        <p className="mt-1 max-w-full truncate text-[13px] text-ink-2">“{name}” is protected.</p>
        <input
          autoFocus
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Password"
          className="mt-5 h-10 w-full rounded-[10px] bg-surface-2 px-3 text-[14px] outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/50"
          style={{ userSelect: "text" }}
        />
        <button className="mt-3 h-10 w-full rounded-[10px] bg-accent text-[14px] font-medium text-accent-ink transition-transform active:scale-[0.98]">Unlock</button>
      </form>
    </div>
  );
}
