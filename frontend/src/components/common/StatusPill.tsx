import { cn } from "@/lib/utils";
import type { DriverStatus } from "@/lib/api/types";
import { statusLabel } from "@/lib/format";

const styles: Record<DriverStatus, string> = {
  driving: "bg-primary/15 text-primary",
  available: "bg-success/15 text-[var(--success)]",
  resting: "bg-warning/15 text-[var(--warning)]",
  off_duty: "bg-secondary text-muted-foreground",
};

const dots: Record<DriverStatus, string> = {
  driving: "bg-primary",
  available: "bg-[var(--success)]",
  resting: "bg-[var(--warning)]",
  off_duty: "bg-muted-foreground",
};

export function StatusPill({ status, className }: { status: DriverStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        styles[status],
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", dots[status])} />
      {statusLabel[status]}
    </span>
  );
}
