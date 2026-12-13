import { Button } from "@ui-sdk/react/button";
import { BookOpen, ArrowLeft } from "lucide-react";

export function StoryViewButton({
  active,
  onClick,
}: {
  active: boolean;
  onClick: () => void;
}) {
  const Icon = active ? ArrowLeft : BookOpen;
  const label = active ? "Return to village" : "Story view";
  return (
    <Button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="pointer-events-auto inline-flex h-11 items-center gap-2 rounded-full bg-[#fff9ec] px-3 text-sm font-semibold text-[#543e2b] shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#72502f]"
    >
      <Icon aria-hidden size={18} />
      <span className={active ? "" : "hidden md:inline"}>{label}</span>
    </Button>
  );
}
