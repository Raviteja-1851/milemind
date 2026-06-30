import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  delta,
  icon: Icon,
  tone = "primary",
  hint,
}: {
  label: string;
  value: string;
  delta?: number;
  icon: LucideIcon;
  tone?: "primary" | "success" | "warning" | "danger";
  hint?: string;
}) {
  const toneBg = {
    primary: "bg-primary/15 text-primary",
    success: "bg-success/15 text-[var(--success)]",
    warning: "bg-warning/15 text-[var(--warning)]",
    danger: "bg-destructive/15 text-destructive",
  }[tone];

  const up = (delta ?? 0) >= 0;

  return (
    <Card className="border-border/60 bg-card p-5 shadow-none">
      <div className="flex items-start justify-between">
        <div className={cn("grid size-10 place-items-center rounded-lg", toneBg)}>
          <Icon className="size-5" />
        </div>
        {delta !== undefined ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium",
              up ? "bg-success/10 text-[var(--success)]" : "bg-destructive/10 text-destructive",
            )}
          >
            {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(delta).toFixed(1)}%
          </span>
        ) : null}
      </div>
      <div className="mt-5">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className="mt-1 font-mono text-2xl font-semibold text-foreground">{value}</div>
        {hint ? <div className="mt-1 text-xs text-muted-foreground">{hint}</div> : null}
      </div>
    </Card>
  );
}
