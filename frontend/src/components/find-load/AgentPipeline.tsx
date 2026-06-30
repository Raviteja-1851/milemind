import { Check, CircleDashed, Loader2, type LucideIcon, XCircle } from "lucide-react";
import type { AgentEvent, AgentStepStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const icons: Record<AgentStepStatus, LucideIcon> = {
  pending: CircleDashed,
  running: Loader2,
  done: Check,
  error: XCircle,
};

const tones: Record<AgentStepStatus, string> = {
  pending: "text-muted-foreground bg-secondary",
  running: "text-primary bg-primary/15",
  done: "text-[var(--success)] bg-success/15",
  error: "text-destructive bg-destructive/15",
};

export function AgentPipeline({ events }: { events: AgentEvent[] }) {
  if (events.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/60 bg-[var(--surface)] p-6 text-center text-sm text-muted-foreground">
        Agent pipeline will stream live once you start a search.
      </div>
    );
  }
  return (
    <ol className="space-y-2">
      {events.map((e) => {
        const Icon = icons[e.status];
        return (
          <li
            key={e.step}
            className="flex items-start gap-3 rounded-lg border border-border/60 bg-[var(--surface)] p-3"
          >
            <span className={cn("grid size-7 place-items-center rounded-md", tones[e.status])}>
              <Icon className={cn("size-4", e.status === "running" && "animate-spin")} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-foreground">{e.label}</div>
              {e.detail ? <div className="text-xs text-muted-foreground">{e.detail}</div> : null}
            </div>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {e.status}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
