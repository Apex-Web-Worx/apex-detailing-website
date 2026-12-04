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
      className="glass animate-rise space-y-4 rounded-2xl p-5"
    >
      <div>
        <h2 className="font-display text-xl">Create event</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Name the job (e.g. “date with Destiny”). You’ll go to its clock page
          to start and stop time — the clock keeps running overnight until you
          stop it.
        </p>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Event name
        </span>
        <input
          className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="date with Destiny"
          autoFocus
        />
      </label>

      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

      <button
        type="submit"
        className="w-full rounded-xl bg-[var(--day)] px-4 py-3 text-sm font-bold text-[#041018] transition hover:brightness-110"
      >
        Create & open clock
      </button>
    </form>
  );
}
