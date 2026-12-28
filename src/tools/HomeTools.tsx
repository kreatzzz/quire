// The tools people reach for most, on the home screen.
import { LayoutGrid } from "lucide-react";
import { openTools } from "./actions";
import { ToolButton, TOOLS as T } from "./catalog";

const COMMON = [T.combine, T.split, T.pictures, T.reduce, T.sign];

export default function HomeTools() {
  return (
    <div className="animate-fade grid grid-cols-6 gap-1 max-[680px]:grid-cols-3">
      {COMMON.map((t) => (
        <ToolButton key={t.label} tool={t} onClick={() => void t.run()} />
      ))}
      <ToolButton tool={{ label: "All tools", detail: "See every tool", icon: LayoutGrid }} onClick={openTools} />
    </div>
  );
}
