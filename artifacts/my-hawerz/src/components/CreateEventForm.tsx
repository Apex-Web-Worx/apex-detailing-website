import { Plus } from "lucide-react";
import { useState } from "react";

export function CreateEventForm({
  onCreate,
}: {
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name the event");
      return;
    }
    setError(null);
    onCreate(trimmed);
    setName("");
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="glass flex items-stretch overflow-hidden rounded-2xl">
        <input
          className="tap min-w-0 flex-1 border-0 bg-transparent px-4 py-3.5 text-base outline-none placeholder:text-[var(--muted)] focus:ring-0"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New event name"
          enterKeyHint="go"
          aria-label="Event name"
        />
        <button
          type="submit"
          className="tap inline-flex min-h-12 shrink-0 items-center gap-1.5 bg-[var(--day)] px-4 text-sm font-bold text-[#041018]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
          Add
        </button>
      </div>
      {error ? <p className="px-1 text-sm text-[var(--danger)]">{error}</p> : null}
    </form>
  );
}
