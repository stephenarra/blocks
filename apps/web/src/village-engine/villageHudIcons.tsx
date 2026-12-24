/**
 * Hand-drawn ink icons for village things. Presentation-only SVGs that inherit
 * currentColor so they read like pen strokes on paper.
 */

import type { ReactNode } from "react";

function InkSvg({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

type InkIconProps = { className?: string };

export function InkCottageIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M3.2 11.2 12 4.2l8.8 7" />
      <path d="M5.2 10.4V19.6h13.6V10.4" />
      <path d="M9.8 19.6v-5.4h4.4v5.4" />
      <path d="M15.8 6.4V4.1h2.4v4" />
      <path d="M12 12.8v2.2" />
    </InkSvg>
  );
}

export function InkGardenIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M12 20v-8.2" />
      <path d="M12 15.4c-3.6-.8-4.8-3.4-4.9-5.8 3.2.2 4.9 2.2 4.9 5.8Z" />
      <path d="M12 13.4c3.4-.8 5-3 5.2-5.2-3 .2-5.2 1.8-5.2 5.2Z" />
      <path d="M12 8.6c-1.8-.3-2.8-1.5-3.1-3.1 1.9.1 3.1 1 3.1 3.1Z" />
      <path d="M12 8.4c1.6-.3 2.5-1.2 2.8-2.6-1.7.1-2.8.9-2.8 2.6Z" />
      <path d="M7.2 20h9.6" />
    </InkSvg>
  );
}

export function InkStoreIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M3 10.2 12 4l9 6.2" />
      <path d="M4.8 10.4v9.2h14.4v-9.2" />
      <path d="M9 19.6v-6.2h6v6.2" />
      <path d="M10.4 7.8h3.2" />
      <path d="M4.8 13.4h14.4" />
    </InkSvg>
  );
}


export function InkDockIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M3.4 18.6h17.2" />
      <path d="M5.4 15.2h13.2v3.4H5.4Z" />
      <path d="M7 15.2V9.8M11 15.2V8.6M15 15.2V8.2M17 15.2v-6" />
      <path d="M3.2 19.4c2-1.6 4 1.6 6 0 2-1.6 4 1.6 6 0 2-1.6 4 1.6 6 0" />
    </InkSvg>
  );
}

export function InkRoadIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M8.4 20.4c-.8-4.6 1.4-6.6 1.2-10.4-.1-2.6-1-4-1-6.4" />
      <path d="M15.6 20.4c.8-4.6-1.4-6.6-1.2-10.4.1-2.6 1-4 1-6.4" />
      <path d="M12 17.6v-1.8M12 12.6V10.8M12 7.6V5.8" />
    </InkSvg>
  );
}

export function InkWallIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M4 19.4V8.2h16v11.2" />
      <path d="M4 12h16M4 15.7h16" />
      <path d="M9.2 8.2v3.8M14.8 8.2v3.8M7 12v3.7M12 12v3.7M17 12v3.7M9.4 15.7v3.7M14.6 15.7v3.7" />
      <path d="M3 19.6h18" />
    </InkSvg>
  );
}

export function InkCrossingIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M3.4 14.2h17.2" />
      <path d="M6.2 14V8.8M17.8 14V8.8" />
      <path d="M6.2 8.8c3 3 8.6 3 11.6 0" />
      <path d="M3.4 18.2c1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0" />
      <path d="M6.8 11.6v2.4M12 12.4v1.8M17.2 11.6v2.4" />
    </InkSvg>
  );
}

export function InkMeadowIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M3 19.6h18" />
      <path d="M5.2 19.4c.4-3.2 1.6-5.6 3.4-7.6" />
      <path d="M9.2 19.4c0-3.4.8-6 2.2-8.4" />
      <path d="M13.6 19.4c.2-3.2 1.3-5.8 3-7.8" />
      <path d="M17.8 19.4c.2-2.6.8-4.4 1.8-5.8" />
      <path d="M8.6 15.2c-1.6-.2-2.6-1-3.2-2.4" />
      <path d="M13 14.2c1.4-.4 2.3-1.2 2.9-2.4" />
    </InkSvg>
  );
}

export function InkHillIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M2.8 19.4c2.2-6.8 6.2-10 9.2-10s7 3.2 9.2 10" />
      <path d="M7.4 19.3c1.6-1.8 3.2-2.7 4.6-2.7s3 .9 4.6 2.7" />
      <path d="M9.4 12.8c1.6-.8 3.6-.8 5.2 0" />
      <path d="M3 19.6h18" />
    </InkSvg>
  );
}

export function InkWaterIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M3 8.2c1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1-.9 1.8-.9 2.8 0" />
      <path d="M3 13c1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1-.9 1.8-.9 2.8 0" />
      <path d="M3 17.8c1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1.8-1.8 3.6 1.8 5.4 0 1-.9 1.8-.9 2.8 0" />
    </InkSvg>
  );
}

export function InkVillagersIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <circle cx="8.2" cy="7.2" r="2.5" />
      <path d="M3.6 19.2c0-3.8 2-5.9 4.6-5.9s4.6 2.1 4.6 5.9" />
      <circle cx="16.2" cy="8.2" r="2.2" />
      <path d="M12.8 19.2c.2-3.4 1.8-5.3 3.8-5.3 2.1 0 3.8 1.8 4 5.3" />
    </InkSvg>
  );
}

export function InkBasketIcon({ className }: InkIconProps) {
  return (
    <InkSvg className={className}>
      <path d="M5 9.2h14l-1.8 10H7Z" />
      <path d="M8.2 9.2c0-4.6 7.6-4.6 7.6 0" />
      <path d="M5.4 13h13.2" />
      <path d="M9.4 9.4 8.6 19M14.6 9.4l.8 9.6" />
    </InkSvg>
  );
}
