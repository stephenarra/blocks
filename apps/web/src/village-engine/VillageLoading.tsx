export function VillageLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading Village"
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-[#f4ead8] text-[#5e5142]"
    >
      <div className="flex flex-col items-center gap-3">
        <svg
          aria-hidden="true"
          viewBox="0 0 32 32"
          className="h-8 w-8 animate-spin"
          fill="none"
        >
          <circle
            cx="16"
            cy="16"
            r="12"
            stroke="currentColor"
            strokeOpacity="0.2"
            strokeWidth="3"
          />
          <path
            d="M28 16a12 12 0 0 0-12-12"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
        <p className="font-serif text-sm italic">Opening the village…</p>
      </div>
    </div>
  );
}
