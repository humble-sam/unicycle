import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { freelancersApi } from "@/lib/platform/freelancers";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#.\- ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

/** Tag input for skills (max 15, normalized) with autocomplete from existing skill tags. */
export function SkillsInput({ value, onChange, max = 15, placeholder, id }: { value: string[]; onChange: (v: string[]) => void; max?: number; placeholder?: string; id?: string }) {
  const [text, setText] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => {
    const q = norm(text);
    if (!q) { setSuggestions([]); return; }
    const timer = setTimeout(() => {
      freelancersApi.skills(q).then((r) => setSuggestions(r.skills.filter((s) => !value.includes(s)).slice(0, 6))).catch(() => setSuggestions([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [text, value]);
  const add = (raw: string) => {
    const s = norm(raw);
    if (s && !value.includes(s) && value.length < max) onChange([...value, s]);
    setText("");
    setSuggestions([]);
  };
  return (
    <div className="min-w-0 space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((s) => (
            <span key={s} className="pill inline-flex max-w-full items-center gap-1">
              <span className="truncate">{s}</span>
              <button type="button" aria-label={`Remove ${s}`} onClick={() => onChange(value.filter((x) => x !== s))} className="-mr-1 rounded-full p-1 hover:bg-muted"><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
      <Input id={id} value={text} disabled={value.length >= max} placeholder={placeholder} maxLength={40}
        onChange={(e) => { const v = e.target.value; if (v.endsWith(",")) add(v.slice(0, -1)); else setText(v); }}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }}
        onBlur={() => { if (text.trim()) add(text); }} />
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Suggestions">
          {suggestions.map((s) => (
            <button key={s} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)} className="min-h-9 rounded-full border px-3 text-xs hover:bg-muted">+ {s}</button>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{value.length}/{max}</p>
    </div>
  );
}
