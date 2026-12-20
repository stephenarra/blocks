"use client";

import { FloatingDock } from "./FloatingDock";

interface BuilderDockProps {
  onOpenStudio: () => void;
  hasActiveAdvancedSettings: boolean;
}

export const BuilderDock = ({
  onOpenStudio,
  hasActiveAdvancedSettings,
}: BuilderDockProps) => (
  <FloatingDock
    testId="builder-dock"
    onOpenStudio={onOpenStudio}
    hasActiveAdvancedSettings={hasActiveAdvancedSettings}
  />
);
