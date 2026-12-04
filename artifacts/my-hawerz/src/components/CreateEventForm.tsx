import { useState } from "react";

export function CreateEventForm({
  onCreate,
}: {
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState("date with Destiny");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the event a name");
      return;
    }
    setError(null);
    onCreate(trimmed);
  }

  return (
    <form
      onSubmit={submit}
      className="glass animate-rise space-y-3 rounded-2xl p-4"
    >
      <h2 className="font-display text-xl">New event</h2>

      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Name
        </span>
        <input
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none ring-[var(--day)] focus:ring-2"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="date with Destiny"
          enterKeyHint="done"
        />
      </label>

      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

      <button
        type="submit"
        className="tap min-h-12 w-full rounded-xl bg-[var(--day)] px-4 text-base font-bold text-[#041018]"
      >
        Create
      </button>
    </form>
  );
}
