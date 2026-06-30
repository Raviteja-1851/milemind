import { ArrowRight, Building2, Gauge, MapPin, Package } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Load } from "@/lib/api/types";
import { fmtMiles, fmtUSD } from "@/lib/format";

function scoreTone(score: number) {
  if (score >= 85) return "text-[var(--success)] bg-success/15";
  if (score >= 70) return "text-primary bg-primary/15";
  return "text-[var(--warning)] bg-warning/15";
}

export function LoadResultCard({ load, onAssign }: { load: Load; onAssign?: (l: Load) => void }) {
  return (
    <Card className="border-border/60 bg-card p-5 shadow-none">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-base font-semibold text-foreground">
            <MapPin className="size-4 text-primary" />
            {load.origin}
            <ArrowRight className="size-4 text-muted-foreground" />
            {load.destination}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1"><Package className="size-3" /> {load.equipment} · {fmtMiles(load.weight / 1)} lbs</span>
            <span className="inline-flex items-center gap-1"><Building2 className="size-3" /> {load.broker} · ★ {load.brokerRating.toFixed(1)}</span>
          </div>
        </div>
        <div className={`grid size-14 shrink-0 place-items-center rounded-xl text-center font-mono ${scoreTone(load.profitScore)}`}>
          <div>
            <div className="text-base font-semibold leading-none">{load.profitScore}</div>
            <div className="text-[9px] uppercase tracking-wider opacity-80">score</div>
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Rate" value={fmtUSD(load.rate)} />
        <Metric label="RPM" value={`$${load.rpm.toFixed(2)}`} icon={Gauge} />
        <Metric label="Miles" value={fmtMiles(load.miles)} sub={`${load.deadheadMiles} mi DH`} />
        <Metric label="Est. profit" value={fmtUSD(load.profit)} tone="success" />
      </div>

      {load.costBreakdown ? (
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-border/60 bg-[var(--surface)] p-3 text-xs sm:grid-cols-3">
          <CostRow label="Fuel" value={load.costBreakdown.fuel} />
          <CostRow label="Driver pay" value={load.costBreakdown.driverPay} />
          <CostRow label="Maintenance" value={load.costBreakdown.maintenance} />
          <CostRow label="Insurance" value={load.costBreakdown.insurance} />
          <CostRow label="Tolls" value={load.costBreakdown.tolls} />
          <CostRow label="Return penalty" value={load.costBreakdown.returnPenalty} tone="warning" />
        </div>
      ) : null}

      <div className="mt-4 flex items-center justify-between">
        <Badge variant="outline" className="border-border/60 text-muted-foreground">
          Pickup {new Date(load.pickupAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric" })}
        </Badge>
        <Button size="sm" className="gap-1.5" onClick={() => onAssign?.(load)}>
          Assign driver
          <ArrowRight className="size-4" />
        </Button>
      </div>
    </Card>
  );
}

function Metric({
  label,
  value,
  sub,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "success";
  icon?: typeof Gauge;
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-[var(--surface)] p-3">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
        {Icon ? <Icon className="size-3" /> : null} {label}
      </div>
      <div className={`mt-1 font-mono text-sm font-semibold ${tone === "success" ? "text-[var(--success)]" : "text-foreground"}`}>
        {value}
      </div>
      {sub ? <div className="text-[10px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function CostRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "warning";
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-mono text-foreground ${tone === "warning" ? "text-[var(--warning)]" : ""}`}>
        {fmtUSD(value)}
      </span>
    </div>
  );
}
