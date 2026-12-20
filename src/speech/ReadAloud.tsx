import { Pause, Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "../ui/IconButton";
import { close, configure, togglePause, useReader } from "./reader";

const RATES = [0.75, 1, 1.25, 1.5, 2];
const select = "h-8 rounded-full bg-transparent px-2 text-[13px] font-medium text-ink outline-none hover:bg-surface-2 focus:bg-surface-2";

// The small floating player: play/pause, voice, speed, close.
export default function ReadAloud() {
  const playing = useReader((r) => r.playing && !r.paused);
  const voice = useReader((r) => r.voice);
  const rate = useReader((r) => r.rate);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => speechSynthesis.getVoices());

  // Voices load asynchronously in Chrome.
  useEffect(() => {
    const load = () => setVoices(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", load);
    return () => speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  const lang = navigator.language.slice(0, 2);
  // The reader's language first, then the rest; long lists are what they are.
  const sorted = [...voices].sort((a, b) => Number(b.lang.startsWith(lang)) - Number(a.lang.startsWith(lang)) || a.name.localeCompare(b.name));

  return (
    <div
      role="toolbar"
      aria-label="Read aloud"
      className="glass animate-rise fixed right-4 bottom-4 z-40 flex h-12 items-center gap-0.5 rounded-full px-1.5"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <IconButton icon={playing ? Pause : Play} label={playing ? "Pause" : "Read aloud"} shortcut="Alt+R" className="rounded-full" onClick={() => togglePause()} />
      <select aria-label="Voice" value={voice} onChange={(e) => configure({ voice: e.target.value })} className={`${select} max-w-[150px] truncate`}>
        <option value="">Default voice</option>
        {sorted.map((v) => (
          <option key={v.voiceURI} value={v.voiceURI}>
            {v.name}
          </option>
        ))}
      </select>
      <select aria-label="Speed" value={rate} onChange={(e) => configure({ rate: Number(e.target.value) })} className={`${select} tabular`}>
        {RATES.map((r) => (
          <option key={r} value={r}>
            {r}×
          </option>
        ))}
      </select>
      <IconButton icon={X} label="Stop reading" size="sm" className="rounded-full" onClick={close} />
    </div>
  );
}
