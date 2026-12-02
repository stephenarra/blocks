import { useEffect, useRef } from "react";

type HoldButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  onHoldStart: () => void;
  onHoldEnd: () => void;
};

/** Stays active for the whole press, including when a thumb slides off the control. */
export function HoldButton({
  onHoldStart,
  onHoldEnd,
  onContextMenu,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  onLostPointerCapture,
  type = "button",
  ...props
}: HoldButtonProps) {
  const holding = useRef(false);
  const onHoldEndRef = useRef(onHoldEnd);
  onHoldEndRef.current = onHoldEnd;

  const end = () => {
    if (!holding.current) return;
    holding.current = false;
    onHoldEndRef.current();
  };

  useEffect(() => () => end(), []);

  return (
    <button
      type={type}
      data-touch="hold"
      {...props}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu?.(event);
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (event.defaultPrevented || event.button > 0) return;
        const secondaryFinger =
          (event.pointerType === "touch" || event.pointerType === "pen") &&
          event.isPrimary === false;
        if (secondaryFinger) return;
        holding.current = true;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is unavailable in some test environments.
        }
        onHoldStart();
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        end();
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        end();
      }}
      onPointerLeave={(event) => {
        onPointerLeave?.(event);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
        end();
      }}
      onLostPointerCapture={(event) => {
        onLostPointerCapture?.(event);
        end();
      }}
    />
  );
}
