/**
 * Shared parchment HUD styles and paper atmosphere overlays for the live
 * `/village` sandbox and the optional Hero Studio shell.
 *
 * Live-safe: contains no Studio imports.
 */

export const PAPER_GRAIN_URI = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='paper-grain'><feTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#paper-grain)' opacity='0.62'/></svg>"
)}")`;

export const PARCHMENT_BUTTON: React.CSSProperties = {
  minWidth: 44,
  minHeight: 44,
  padding: "0 16px",
  borderRadius: 999,
  border: "1px solid rgba(122, 96, 64, 0.28)",
  background: "rgba(248, 241, 224, 0.86)",
  color: "#5b4630",
  fontFamily:
    "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
  fontSize: 15,
  letterSpacing: "0.015em",
  cursor: "pointer",
  boxShadow: "0 2px 10px rgba(84, 62, 38, 0.12)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  transition: "background 160ms ease, transform 160ms ease, opacity 160ms ease",
  userSelect: "none",
};

export const buttonStyle = (disabled = false): React.CSSProperties => ({
  ...PARCHMENT_BUTTON,
  opacity: disabled ? 0.45 : 1,
  cursor: disabled ? "default" : "pointer",
});

export const iconButtonStyle = (disabled = false): React.CSSProperties => ({
  ...buttonStyle(disabled),
  minWidth: 44,
  width: 44,
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
});

/** Cold-press cotton paper grain and soft paper-edge vignette. */
export function VillagePaperOverlay({ dusk }: { dusk: boolean }) {
  return (
    <>
      {/* Cold-press cotton paper grain over the whole viewport */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 5,
          pointerEvents: "none",
          backgroundImage: PAPER_GRAIN_URI,
          backgroundSize: "240px 240px",
          mixBlendMode: "multiply",
          opacity: dusk ? 0.09 : 0.16,
          transition: "opacity 600ms ease",
        }}
      />

      {/* Soft paper-edge vignette */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 6,
          pointerEvents: "none",
          background: dusk
            ? "radial-gradient(ellipse at center, rgba(0, 0, 0, 0) 50%, rgba(14, 11, 20, 0.46) 100%)"
            : "radial-gradient(ellipse at center, rgba(246, 238, 219, 0) 52%, rgba(112, 84, 52, 0.2) 100%)",
          mixBlendMode: "multiply",
          transition: "background 600ms ease",
        }}
      />
    </>
  );
}
