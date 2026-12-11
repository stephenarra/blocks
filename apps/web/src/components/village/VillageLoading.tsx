export function VillageLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Village"
      className="fixed inset-0 flex items-center justify-center overflow-hidden bg-[#f4ead8]"
    >
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,#fffaf2_0%,#f0e2cb_48%,#d9c4a2_100%)]"
      />
      <div
        aria-hidden
        className="absolute h-40 w-64 rounded-[50%] bg-white/45 blur-2xl"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="animate-[village-shimmer_2.2s_ease-in-out_infinite] absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent" />
      </div>
      <div className="relative flex flex-col items-center gap-3">
        <span
          aria-hidden
          className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#c65d42] shadow-[0_0_0_6px_rgba(198,93,66,0.16)]"
        />
        <p className="text-sm font-semibold tracking-wide text-[#5e5142]">Village</p>
      </div>
    </div>
  );
}
