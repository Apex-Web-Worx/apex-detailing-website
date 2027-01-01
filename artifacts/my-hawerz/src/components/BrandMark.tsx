import { motion } from "framer-motion";

/** Shared hawerz mark — logo + wordmark. */
export function BrandMark({
  size = "md",
  showWord = true,
  className = "",
}: {
  size?: "sm" | "md" | "lg" | "hero";
  showWord?: boolean;
  className?: string;
}) {
  const px =
    size === "hero" ? 72 : size === "lg" ? 48 : size === "md" ? 36 : 28;
  const wordClass =
    size === "hero"
      ? "font-display text-[2.75rem] leading-none tracking-tight"
      : size === "lg"
        ? "font-display text-2xl tracking-tight"
        : size === "md"
          ? "font-display text-xl tracking-tight"
          : "font-display text-base tracking-tight";

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <img
        src="/hawerz-logo.png"
        alt=""
        width={px}
        height={px}
        className="shrink-0 rounded-[22%] object-cover shadow-[0_8px_28px_rgba(0,0,0,0.35)]"
        style={{ width: px, height: px }}
      />
      {showWord ? (
        <span className={`${wordClass} text-[var(--brand)]`}>hawerz</span>
      ) : (
        <span className="sr-only">hawerz</span>
      )}
    </div>
  );
}

/** Full-bleed brand strip for the home first viewport. */
export function BrandHero({ weekLabel }: { weekLabel: string }) {
  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="brand-hero relative mb-2 overflow-hidden rounded-2xl px-3 py-2.5 md:hidden"
      >
        <p className="text-xs leading-snug text-[var(--muted)]">
          Clock shifts by day. Night hours, calendar sync, Telegram check-ins.
          {" · "}
          This week {weekLabel}
        </p>
      </motion.section>
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="brand-hero relative mb-5 hidden overflow-hidden rounded-[1.85rem] px-5 pb-6 pt-7 md:block"
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-55"
          style={{
            backgroundImage: "url(/hawerz-logo.png)",
            backgroundSize: "140% auto",
            backgroundPosition: "118% -18%",
            backgroundRepeat: "no-repeat",
            filter: "blur(0.5px) saturate(1.1)",
            maskImage:
              "linear-gradient(120deg, transparent 28%, black 70%, black 100%)",
          }}
          aria-hidden
        />
        <div className="relative">
          <BrandMark size="hero" />
          <p className="mt-4 max-w-[18rem] text-sm leading-snug text-[var(--muted)]">
            Clock shifts by day. Night hours, calendar sync, Telegram check-ins.
          </p>
          <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--day)]">
            This week · {weekLabel}
          </p>
        </div>
      </motion.section>
    </>
  );
}
