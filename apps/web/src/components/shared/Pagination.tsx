import { Button } from "@/lib/ui/button";
import { ChevronRight, ChevronLeft } from "lucide-react";
import { cn, ClassValue } from "@/lib/utils";

interface PaginationProps {
  limit: number;
  page: number;
  total: number;
  onPageChange: (page: number) => void;
  className: ClassValue;
}

export default function Pagination({
  page,
  limit,
  total,
  onPageChange,
  className,
}: PaginationProps) {
  const pageCount = Math.ceil(total / limit);

  if (pageCount <= 1) return null;

  const hasPrev = page > 0;
  const hasNext = page < pageCount - 1;

  return (
    <nav
      aria-label="Model pages"
      className={cn(className, "flex items-center justify-center")}
    >
      <Button
        variant="ghost"
        aria-label="Previous page"
        disabled={!hasPrev}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft />
      </Button>
      <span aria-live="polite" className="px-3 text-sm text-slate-600">
        Page {page + 1} of {pageCount}
      </span>
      <Button
        variant="ghost"
        aria-label="Next page"
        disabled={!hasNext}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight />
      </Button>
    </nav>
  );
}
