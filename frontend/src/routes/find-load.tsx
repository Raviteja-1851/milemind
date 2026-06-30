import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellRing,
  Calculator,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Globe,
  MapPin,
  MessageSquare,
  Radar,
  Truck,
  User,
} from "lucide-react";

import { api } from "@/lib/api";
import type { AgentEvent, Driver, Load, MarketGrade, UsMarket } from "@/lib/api/types";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { fmtNum, fmtUSD } from "@/lib/format";

export const Route = createFileRoute("/find-load")({
  head: () => ({
    meta: [
      { title: "Find Load · MileMind" },
      { name: "description", content: "AI-ranked profitable loads with a live multi-agent pipeline." },
    ],
  }),
  component: FindLoadPage,
});

/* ─────────────── types ─────────────── */

type EquipmentChoice =
  | "Any"
  | "Dry Van"
  | "Flatbed"
  | "Reefer"
  | "Step Deck"
  | "Tanker"
  | "Hotshot";

const EQUIPMENT_OPTIONS: EquipmentChoice[] = [
  "Any", "Dry Van", "Flatbed", "Reefer", "Step Deck", "Tanker", "Hotshot",
];

const REQUIREMENT_OPTIONS = [
  "Hazmat",
  "TWIC",
  "Team Drivers",
  "Tanker Endorsement",
] as const;
type Requirement = (typeof REQUIREMENT_OPTIONS)[number];

type AgentKey = "discovery" | "calculator" | "market" | "notification";
type AgentState = "idle" | "active" | "complete";

interface AgentCardModel {
  key: AgentKey;
  name: string;
  icon: typeof Radar;
  steps: string[]; // matched against AgentEvent.step
}

const AGENTS: AgentCardModel[] = [
  { key: "discovery",    name: "Discovery Agent", icon: Radar,      steps: ["ingest", "filter"] },
  { key: "calculator",   name: "Cost Calculator", icon: Calculator, steps: ["score"] },
  // Market owns several sub-steps so its ring fills gradually (must match
  // MARKET_STEPS in lib/api/http/client.ts).
  { key: "market",       name: "Market Intel",    icon: Globe,      steps: ["mkt-scan", "mkt-query", "mkt-health", "mkt-penalty", "mkt-rank"] },
  { key: "notification", name: "Notification",    icon: Bell,       steps: ["verify"] },
];

interface LogEntry {
  id: string;
  ts: string;
  agent: AgentKey | "system";
  message: string;
}

interface Assignment {
  load: Load;
  messageId: string;
  scheduledAt: number;
  notified: boolean;
}



/* ─────────────── page ─────────────── */

function FindLoadPage() {
  const driversQ = useQuery({ queryKey: ["drivers"], queryFn: () => api.getDrivers() });
  const marketsQ = useQuery({ queryKey: ["us-markets"], queryFn: () => api.getUsMarkets() });

  const availableDrivers = useMemo(
    () => (driversQ.data ?? []).filter((d) => d.status === "available"),
    [driversQ.data],
  );

  const [driverId, setDriverId] = useState<string | undefined>(undefined);
  const driver = availableDrivers.find((d) => d.id === driverId);

  const [origin, setOrigin] = useState("");
  const [radius, setRadius] = useState(200);
  const [equipment, setEquipment] = useState<EquipmentChoice>("Any");
  const [hosHours, setHosHours] = useState(8);
  const [requirements, setRequirements] = useState<Requirement[]>([]);

  // When driver changes, pre-fill origin / equipment / hours
  useEffect(() => {
    if (!driver) return;
    setOrigin(driver.location);
    setHosHours(Math.max(1, Math.min(11, Math.round(driver.hoursRemaining || 8))));
    // The mock Driver type doesn't carry equipment; map by truck heuristically
    setEquipment("Dry Van");
  }, [driver]);

  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [results, setResults] = useState<Load[]>([]);
  const cancelRef = useRef<(() => void) | null>(null);

  const search = useMutation({
    mutationFn: async () => {
      cancelRef.current?.();
      setEvents([]);
      setResults([]);
      setLog([
        logEntry("system", `Booting agents for ${driver?.name ?? "driver"}…`),
        logEntry("discovery", `Scanning ${radius} mi radius around ${origin}`),
      ]);
      cancelRef.current = api.streamAgentEvents(
        { origin, radius, equipment: equipment === "Any" ? undefined : (equipment as Load["equipment"]) },
        (e) => {
          setEvents((prev) => {
            const i = prev.findIndex((p) => p.step === e.step);
            if (i === -1) return [...prev, e];
            const next = [...prev];
            next[i] = e;
            return next;
          });
          const agent = AGENTS.find((a) => a.steps.includes(e.step))?.key ?? "system";
          if (e.status === "running" || e.status === "done") {
            const verb = e.status === "done" ? "✓" : "→";
            setLog((prev) => prev.concat(logEntry(agent, `${verb} ${e.detail ?? e.label}`)));
          }
        },
      );
      const loads = await api.searchLoads({
        origin,
        radius,
        equipment: equipment === "Any" ? undefined : (equipment as Load["equipment"]),
        driverId: driver?.id,
        driverName: driver?.name,
        hoursRemaining: hosHours,
        location: origin,
        requirements,
      });
      console.log("[find-load] searchLoads returned", loads.length, "loads", loads);
      const top = loads.slice(0, 5);
      setResults(top);
      setLog((prev) =>
        prev.concat(logEntry("notification", `${loads.length} loads ranked · top match locked`)),
      );
      return top;
    },
  });

  useEffect(() => () => cancelRef.current?.(), []);

  // ── assignment / notification flow ──
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const notifyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (notifyTimer.current) clearTimeout(notifyTimer.current);
  }, []);

  // Reset assignment when a new search is launched
  useEffect(() => {
    if (search.isPending) {
      setAssignment(null);
      if (notifyTimer.current) clearTimeout(notifyTimer.current);
    }
  }, [search.isPending]);

  function handleAssign(load: Load) {
    if (!driver) return;
    const messageId = `MSG-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const scheduledAt = new Date(load.pickupAt).getTime() - 60 * 60 * 1000; // 1h before pickup
    setAssignment({ load, messageId, scheduledAt, notified: false });
    setLog((prev) =>
      prev.concat(
        logEntry("notification", `→ Dispatching SMS to ${driver.name} for ${load.id.toUpperCase()}`),
      ),
    );
    void api.assignLoad(driver.id, load.id);
    // Simulate SSE event type="notified"
    notifyTimer.current = setTimeout(() => {
      setAssignment((a) => (a ? { ...a, notified: true } : a));
      setLog((prev) =>
        prev.concat(
          logEntry("notification", `✓ notified · sms=${messageId} · reminder scheduled`),
        ),
      );
    }, 1500);
  }

  // derive per-agent state (no fake percentages)
  const agentStatuses = useMemo(() => {
    return AGENTS.map((a) => {
      const subs = events.filter((e) => a.steps.includes(e.step));
      if (subs.length === 0) {
        return { key: a.key, state: "idle" as AgentState, msg: "Standing by" };
      }
      const doneCount = subs.filter((e) => e.status === "done").length;
      const last = subs[subs.length - 1];
      if (doneCount === a.steps.length) {
        return { key: a.key, state: "complete" as AgentState, msg: last.detail ?? last.label };
      }
      const running = subs.find((e) => e.status === "running");
      const msg =
        running?.detail ?? running?.label ?? last.detail ?? last.label ?? "Running...";
      return { key: a.key, state: "active" as AgentState, msg };
    });
  }, [events]);

  // Override notification agent state based on assignment
  const effectiveAgentStatuses = useMemo(() => {
    if (!assignment) return agentStatuses;
    return agentStatuses.map((s) =>
      s.key === "notification"
        ? assignment.notified
          ? { ...s, state: "complete" as AgentState, msg: `SMS ${assignment.messageId} delivered` }
          : { ...s, state: "active" as AgentState, msg: "Dispatching SMS…" }
        : s,
    );
  }, [agentStatuses, assignment]);

  const pipelineStages = [
    { label: "Discovery", state: effectiveAgentStatuses[0].state },
    { label: "Calculator", state: effectiveAgentStatuses[1].state },
    { label: "Market", state: effectiveAgentStatuses[2].state },
    {
      label: "Notify",
      state: assignment?.notified
        ? ("complete" as AgentState)
        : assignment
          ? ("active" as AgentState)
          : results.length > 0
            ? ("active" as AgentState)
            : effectiveAgentStatuses[3].state,
    },
  ];

  return (
    <AppShell>
      <PageHeader
        title="Find load"
        description="Pick a driver, dispatch the agent crew, and lock in the most profitable next load."
      />

      <div className="space-y-6 p-4 md:p-8">
        {/* ── Driver selector ── */}
        <Card className="border-border/60 bg-card p-5 shadow-none">
          <Label className="mb-2 block text-sm font-medium text-foreground">Select Driver</Label>
          <Select value={driverId} onValueChange={setDriverId}>
            <SelectTrigger className="h-12 border-border/60 bg-[#0D1526]">
              <SelectValue placeholder="Choose an available driver…" />
            </SelectTrigger>
            <SelectContent>
              {availableDrivers.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  <span className="flex items-center gap-2">
                    <User className="size-3.5 text-muted-foreground" />
                    <span className="font-medium">{d.name}</span>
                    <span className="text-muted-foreground">·</span>
                    <span>Dry Van</span>
                    <span className="text-muted-foreground">·</span>
                    <span>{d.location}</span>
                    <span className="text-muted-foreground">·</span>
                    <span>{d.hoursRemaining.toFixed(1)}h</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {driver ? <DriverCard driver={driver} onLoad={!!assignment} /> : null}
        </Card>

        {/* ── Search form ── */}
        <Card className="border-border/60 bg-card p-5 shadow-none">
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!driver) return;
              search.mutate();
            }}
          >
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="origin">Origin</Label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="origin"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    className="border-border/60 bg-[#0D1526] pl-9"
                    placeholder="Driver location autofills here"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="radius">Search Radius (miles)</Label>
                <Input
                  id="radius"
                  type="number"
                  min={50}
                  max={500}
                  value={radius}
                  onChange={(e) => setRadius(Number(e.target.value))}
                  className="border-border/60 bg-[#0D1526]"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Equipment</Label>
                <Select value={equipment} onValueChange={(v) => setEquipment(v as EquipmentChoice)}>
                  <SelectTrigger className="border-border/60 bg-[#0D1526]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EQUIPMENT_OPTIONS.map((opt) => (
                      <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="hos">Hours on Clock (HOS)</Label>
                <div className="relative">
                  <Clock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="hos"
                    type="number"
                    min={1}
                    max={11}
                    value={hosHours}
                    onChange={(e) => setHosHours(Number(e.target.value))}
                    className="border-border/60 bg-[#0D1526] pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Special Requirements</Label>
              <div className="flex flex-wrap gap-2">
                <RequirementChip
                  label="None"
                  active={requirements.length === 0}
                  onClick={() => setRequirements([])}
                />
                {REQUIREMENT_OPTIONS.map((r) => {
                  const active = requirements.includes(r);
                  return (
                    <RequirementChip
                      key={r}
                      label={r}
                      active={active}
                      onClick={() =>
                        setRequirements((prev) =>
                          active ? prev.filter((x) => x !== r) : [...prev, r],
                        )
                      }
                    />
                  );
                })}
              </div>
            </div>

            <Button
              type="submit"
              disabled={!driver || search.isPending}
              className={cn(
                "w-full gap-2 py-6 text-lg font-semibold",
                "bg-[#F97316] text-white hover:bg-[#F97316]/90",
                "disabled:bg-secondary disabled:text-muted-foreground",
              )}
            >
              <Truck className="size-5" />
              {search.isPending ? "Agents working…" : "Find Most Profitable Load"}
            </Button>
          </form>
        </Card>

        {/* ── Pipeline progress ── */}
        <PipelineProgress stages={pipelineStages} className="rounded-2xl border border-border/60 bg-white/5 p-4 backdrop-blur-md" />

        {/* ── Agent pipeline (4 cards) ── */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {AGENTS.map((a, i) => (
            <AgentCard
              key={a.key}
              name={a.name}
              icon={a.icon}
              state={effectiveAgentStatuses[i].state}
              message={effectiveAgentStatuses[i].msg}
            />
          ))}
        </section>

        {/* ── Log + Results split ── */}
        <section className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,7fr)]">
          <LiveLog entries={log} />
          <Results
            loads={results}
            driverName={driver?.name ?? "driver"}
            markets={marketsQ.data ?? []}
            isPending={search.isPending}
            assignment={assignment}
            onAssign={handleAssign}
          />
        </section>
      </div>
    </AppShell>
  );
}

/* ─────────────── helpers ─────────────── */

function logEntry(agent: LogEntry["agent"], message: string): LogEntry {
  const d = new Date();
  const ts = [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return { id: `${d.getTime()}-${Math.random()}`, ts, agent, message };
}

/* ─────────────── Driver card ─────────────── */

function DriverCard({ driver, onLoad = false }: { driver: Driver; onLoad?: boolean }) {
  const hosPct = Math.min(100, (driver.hoursRemaining / 11) * 100);
  const ringTone = onLoad
    ? "border-[#F59E0B]/30 bg-[#F59E0B]/5"
    : "border-[#F97316]/20 bg-[#F97316]/5";
  const accent = onLoad ? "#F59E0B" : "#F97316";
  return (
    <div className={cn("mt-4 rounded-xl border p-4", ringTone)}>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar className="size-12">
          <AvatarFallback
            className="text-sm font-semibold"
            style={{ background: `${accent}33`, color: accent }}
          >
            {driver.initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{driver.name}</span>
            {onLoad ? (
              <Badge
                className="border-0 text-[10px] font-semibold uppercase tracking-wide"
                style={{ background: `${accent}26`, color: accent }}
              >
                On Load
              </Badge>
            ) : (
              <Badge className="border-0 bg-[#F97316]/15 text-[10px] font-semibold uppercase tracking-wide text-[#F97316]">
                Dry Van
              </Badge>
            )}
            <span className="text-xs text-muted-foreground">· {driver.truck}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" /> {driver.location}
            </span>
            <span className="inline-flex items-center gap-1">★ {driver.rating.toFixed(1)}</span>
          </div>
        </div>
        <div className="w-full sm:w-56">
          <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Hours remaining</span>
            <span className="font-mono text-foreground">{driver.hoursRemaining.toFixed(1)} / 11 h</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary">
            <div className="h-full" style={{ width: `${hosPct}%`, background: accent }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─────────────── Requirement chip ─────────────── */

function RequirementChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-[#F97316] bg-[#F97316]/10 text-[#F97316]"
          : "border-border/60 bg-[#0D1526] text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

/* ─────────────── Agent card ─────────────── */

function AgentCard({
  name,
  icon: Icon,
  state,
  message,
}: {
  name: string;
  icon: typeof Radar;
  state: AgentState;
  message: string;
}) {
  const stateBorder = {
    idle: "border-white/10",
    active: "border-[#F97316]/60 shadow-[0_0_24px_-6px_rgba(249,115,22,0.45)]",
    complete: "border-[#10B981]/50",
  }[state];

  return (
    <div
      className={cn(
        "relative rounded-2xl border bg-white/5 p-5 backdrop-blur-md",
        stateBorder,
      )}
    >
      <div className="absolute right-4 top-4">
        <span
          className={cn(
            "block size-2.5 rounded-full",
            state === "idle" && "bg-white/20",
            state === "active" && "animate-pulse bg-[#F97316]",
            state === "complete" && "bg-[#10B981]",
          )}
        />
      </div>

      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "grid size-9 place-items-center rounded-lg",
            state === "complete"
              ? "bg-[#10B981]/15 text-[#10B981]"
              : state === "active"
                ? "bg-[#F97316]/15 text-[#F97316]"
                : "bg-white/5 text-muted-foreground",
          )}
        >
          <Icon className="size-4.5" />
        </span>
        <span className="text-sm font-semibold text-foreground">{name}</span>
      </div>

      <div className="mt-4 grid place-items-center">
        <ProgressRing state={state} />
      </div>

      <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-center text-xs text-muted-foreground">
        {message}
      </p>
    </div>
  );
}

function ProgressRing({ state }: { state: AgentState }) {
  const size = 88;
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  const trackStroke = "rgba(255,255,255,0.08)";

  if (state === "idle") {
    return (
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size}>
          <circle
            cx={cx}
            cy={cx}
            r={r}
            stroke="rgba(255,255,255,0.15)"
            strokeWidth={stroke}
            fill="none"
          />
        </svg>
      </div>
    );
  }

  if (state === "active") {
    const arc = c * 0.28;
    return (
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="animate-spin" style={{ animationDuration: "1.1s" }}>
          <circle cx={cx} cy={cx} r={r} stroke={trackStroke} strokeWidth={stroke} fill="none" />
          <circle
            cx={cx}
            cy={cx}
            r={r}
            stroke="#F97316"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${arc} ${c - arc}`}
            fill="none"
          />
        </svg>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={cx} cy={cx} r={r} stroke={trackStroke} strokeWidth={stroke} fill="none" />
        <circle
          cx={cx}
          cy={cx}
          r={r}
          stroke="#10B981"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={0}
          fill="none"
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <Check className="size-6 text-[#10B981]" strokeWidth={3} />
      </div>
    </div>
  );
}

/* ─────────────── Live log ─────────────── */

const LOG_COLORS: Record<LogEntry["agent"], string> = {
  discovery: "text-orange-400",
  calculator: "text-cyan-400",
  market: "text-green-400",
  notification: "text-purple-400",
  system: "text-muted-foreground",
};

function LiveLog({ entries }: { entries: LogEntry[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: "smooth" });
  }, [entries]);

  return (
    <div className="flex h-full min-h-[24rem] flex-col overflow-hidden rounded-2xl border border-border/60 bg-[#020810]">
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3 font-mono text-xs">
        <span className="text-foreground">Agent Activity</span>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-[#10B981]" />
          live
        </span>
      </div>
      <div ref={ref} className="flex-1 overflow-y-auto p-4 font-mono text-[11px] leading-relaxed">
        {entries.length === 0 ? (
          <div className="text-muted-foreground">
            <span className="text-[#10B981]">$</span> waiting for dispatcher input
            <span className="ml-1 inline-block h-3 w-1.5 animate-pulse bg-[#10B981] align-middle" />
          </div>
        ) : (
          <>
            {entries.map((e) => (
              <div key={e.id} className="whitespace-pre-wrap">
                <span className="text-muted-foreground">[{e.ts}]</span>{" "}
                <span className={cn("uppercase", LOG_COLORS[e.agent])}>{e.agent}</span>{" "}
                <span className="text-foreground/90">{e.message}</span>
              </div>
            ))}
            <div className="mt-1">
              <span className="text-[#10B981]">$</span>
              <span className="ml-1 inline-block h-3 w-1.5 animate-pulse bg-[#10B981] align-middle" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─────────────── Results ─────────────── */

function Results({
  loads,
  driverName,
  markets,
  isPending,
  assignment,
  onAssign,
}: {
  loads: Load[];
  driverName: string;
  markets: UsMarket[];
  isPending: boolean;
  assignment: Assignment | null;
  onAssign: (load: Load) => void;
}) {
  if (loads.length === 0) {
    return (
      <Card className="grid min-h-[24rem] place-items-center border-dashed border-border/60 bg-card p-10 text-center text-sm text-muted-foreground shadow-none">
        {isPending
          ? "Agents are scoring candidate loads…"
          : "Select a driver and run the agents to see ranked load matches here."}
      </Card>
    );
  }

  // If a load has been assigned, show only that load (success panel if notified)
  if (assignment) {
    const market = pickMarket(assignment.load, markets);
    return (
      <div>
        <div className="mb-4">
          <h2 className="text-base font-semibold text-foreground">
            Assigned to {driverName}
          </h2>
          <p className="text-xs text-muted-foreground">
            {assignment.notified
              ? "Driver has been notified and pickup reminder is scheduled."
              : "Dispatching SMS to driver…"}
          </p>
        </div>
        {assignment.notified ? (
          <NotificationSuccessPanel
            assignment={assignment}
            driverName={driverName}
          />
        ) : (
          <RankedLoadCard
            load={assignment.load}
            rank={1}
            driverName={driverName}
            market={market}
            onAssign={onAssign}
            assigning
          />
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-base font-semibold text-foreground">
          Top {loads.length} Loads for {driverName}
        </h2>
        <p className="text-xs text-muted-foreground">
          Ranked by true net profit including return deadhead penalty
        </p>
      </div>
      <div className="space-y-3">
        {loads.map((l, i) => (
          <RankedLoadCard
            key={l.id}
            load={l}
            rank={i + 1}
            driverName={driverName}
            market={pickMarket(l, markets)}
            onAssign={onAssign}
          />
        ))}
      </div>
    </div>
  );
}

/* ─────────────── Notification success panel ─────────────── */

function NotificationSuccessPanel({
  assignment,
  driverName,
}: {
  assignment: Assignment;
  driverName: string;
}) {
  const { load, messageId, scheduledAt } = assignment;
  const [originCity, originState] = splitCityState(load.origin);
  const [destCity, destState] = splitCityState(load.destination);

  // recompute net profit using same ATRI factors as the card
  const totalCost =
    load.miles * (0.659 + 0.779 + 0.207 + 0.099 + 0.071) +
    load.deadheadMiles * (0.659 + 0.207);
  const netProfit = load.rate - totalCost;

  const fmtDT = (iso: string | number) =>
    new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

  return (
    <div className="rounded-2xl border border-green-500/30 bg-green-500/10 p-6">
      <div className="flex flex-col items-center gap-2 text-center sm:flex-row sm:text-left">
        <div className="grid size-14 shrink-0 place-items-center rounded-full bg-green-500/20 ring-2 ring-green-500/30">
          <CheckCircle2 className="size-8 text-[#10B981]" strokeWidth={2.5} />
        </div>
        <div>
          <h3 className="text-xl font-bold text-foreground">Driver Notified ✅</h3>
          <p className="text-sm text-muted-foreground">
            {driverName} · Load {load.id.toUpperCase()}
          </p>
        </div>
        <Badge className="border-0 bg-green-500/15 text-[10px] font-semibold uppercase tracking-wider text-[#10B981] sm:ml-auto">
          Notified
        </Badge>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border/40 bg-[#0D1526]/60 p-3">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <MapPin className="size-3" /> Pickup
          </div>
          <div className="mt-1 text-sm font-semibold text-foreground">
            {originCity}, {originState}
          </div>
          <div className="text-xs text-muted-foreground">{fmtDT(load.pickupAt)}</div>
        </div>
        <div className="rounded-xl border border-border/40 bg-[#0D1526]/60 p-3">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <MapPin className="size-3" /> Delivery
          </div>
          <div className="mt-1 text-sm font-semibold text-foreground">
            {destCity}, {destState}
          </div>
          <div className="text-xs text-muted-foreground">{fmtDT(load.deliverBy)}</div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border/40 bg-[#0D1526]/60 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Rate
          </div>
          <div className="mt-1 font-mono text-xl text-foreground">{fmtUSD(load.rate)}</div>
        </div>
        <div className="rounded-xl border border-green-500/20 bg-green-500/5 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#10B981]">
            Net Profit
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-[#10B981]">
            {fmtUSD(netProfit)}
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2 rounded-xl border border-border/40 bg-[#020810] p-3 font-mono text-xs">
        <div className="flex items-center gap-2 text-foreground">
          <MessageSquare className="size-3.5 text-[#10B981]" />
          <span className="text-muted-foreground">SMS dispatched</span>
          <span className="ml-auto text-foreground">{messageId}</span>
        </div>
        <div className="flex items-center gap-2 text-foreground">
          <BellRing className="size-3.5 text-[#F59E0B]" />
          <span className="text-muted-foreground">Pickup reminder scheduled</span>
          <span className="ml-auto text-foreground">{fmtDT(scheduledAt)}</span>
        </div>
        <div className="flex items-center gap-2 text-foreground">
          <CalendarClock className="size-3.5 text-muted-foreground" />
          <span className="text-muted-foreground">Status</span>
          <span className="ml-auto text-[#10B981]">Delivered</span>
        </div>
      </div>
    </div>
  );
}

function splitCityState(s: string): [string, string] {
  const [c, st] = s.split(",").map((x) => x.trim());
  return [c ?? s, st ?? ""];
}


function pickMarket(load: Load, markets: UsMarket[]): UsMarket {
  const city = load.destination.split(",")[0].trim();
  const exact = markets.find((m) => m.city === city);
  if (exact) return exact;
  // synthetic fallback seeded by load id
  const seed = load.id.charCodeAt(load.id.length - 1) % 4;
  const grades: MarketGrade[] = ["A", "B", "C", "D"];
  return {
    rank: 0,
    city,
    state: load.destination.split(",")[1]?.trim() ?? "—",
    stateName: load.destination.split(",")[1]?.trim() ?? "—",
    outboundLoads: 1200 + seed * 480,
    avgRpm: 2.6 + seed * 0.15,
    laneBalance: 0.85 + (3 - seed) * 0.25,
    grade: grades[seed],
  };
}

/* ─────────────── Ranked load card ─────────────── */

const GRADE_PILL: Record<MarketGrade, string> = {
  A: "bg-[#10B981]/15 text-[#10B981] ring-1 ring-[#10B981]/30",
  B: "bg-[#F59E0B]/15 text-[#F59E0B] ring-1 ring-[#F59E0B]/30",
  C: "bg-[#F97316]/15 text-[#F97316] ring-1 ring-[#F97316]/30",
  D: "bg-[#EF4444]/15 text-[#EF4444] ring-1 ring-[#EF4444]/30",
};

function RankedLoadCard({
  load,
  rank,
  driverName,
  market,
  onAssign,
  assigning = false,
}: {
  load: Load;
  rank: number;
  driverName: string;
  market: UsMarket;
  onAssign?: (load: Load) => void;
  assigning?: boolean;
}) {
  const [open, setOpen] = useState(rank === 1);
  const top = rank === 1;

  // Prefer the real ATRI line items from the backend; fall back to per-mile
  // estimates only when the load carries no costBreakdown.
  const cb = load.costBreakdown;
  const fuel = cb ? cb.fuel : load.miles * 0.659;
  const driverPay = cb ? cb.driverPay : load.miles * 0.779;
  const maintenance = cb ? cb.maintenance : load.miles * 0.207;
  const insurance = cb ? cb.insurance : load.miles * 0.099;
  const tolls = cb ? cb.tolls : load.miles * 0.071;
  const returnPenalty = cb ? cb.returnPenalty : load.deadheadMiles * (0.659 + 0.207);
  const totalCost = fuel + driverPay + maintenance + insurance + tolls + returnPenalty;
  const netProfit = load.profit ?? load.rate - totalCost;

  const marketScore = load.marketScore ?? Math.min(100, Math.max(10, Math.round(market.laneBalance * 50)));
  const marketGrade = load.marketGrade ?? market.grade;
  const healthColor = marketScore >= 80 ? "#10B981" : marketScore >= 60 ? "#F59E0B" : marketScore >= 40 ? "#F97316" : "#EF4444";

  return (
    <Card
      className={cn(
        "border-border/60 bg-card p-5 shadow-none transition-all",
        top &&
          "border-[#F97316]/60 shadow-[0_0_36px_-10px_rgba(249,115,22,0.55)] ring-1 ring-[#F97316]/30",
      )}
    >
      {/* Top row */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="border-border/60 font-mono text-[11px] text-muted-foreground">
          {load.id.toUpperCase()}
        </Badge>
        <Badge variant="outline" className="border-border/60 text-[11px]">{load.equipment}</Badge>
        <div className="ml-auto">
          {top ? (
            <Badge className="border-0 bg-[#F97316] text-white">★ #1 Best</Badge>
          ) : (
            <Badge className="border-0 bg-white/10 text-foreground">#{rank}</Badge>
          )}
        </div>
      </div>

      {/* Route */}
      <div className="mt-3">
        <div className="flex flex-wrap items-center gap-2 text-lg font-semibold text-foreground">
          <span>{load.origin}</span>
          <span className="text-muted-foreground">→</span>
          <span>{load.destination}</span>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          Pickup{" "}
          {new Date(load.pickupAt).toLocaleString(undefined, {
            month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
          })}{" "}
          · Deliver by{" "}
          {new Date(load.deliverBy).toLocaleString(undefined, {
            month: "short", day: "numeric", hour: "numeric",
          })}
        </div>
      </div>

      {/* Route metrics */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Metric label="Gross Rate" value={fmtUSD(load.rate)} valueClass="text-foreground" />
        <Metric label="Loaded Miles" value={fmtNum(load.miles)} valueClass="text-muted-foreground" />
        <Metric label="Deadhead Miles" value={fmtNum(load.deadheadMiles)} valueClass="text-[#F97316]" />
        <Metric label="RPM" value={`$${load.rpm.toFixed(2)}`} valueClass="text-muted-foreground" />
      </div>

      {/* Cost breakdown */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mt-4 flex w-full items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <span>Cost breakdown</span>
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-white/5 p-3 text-xs sm:grid-cols-3">
          <CostRow label="Fuel" value={fuel} />
          <CostRow label="Driver Pay" value={driverPay} />
          <CostRow label="Maintenance" value={maintenance} />
          <CostRow label="Insurance" value={insurance} />
          <CostRow label="Tolls" value={tolls} />
          <CostRow label="Return Penalty" value={returnPenalty} tone="warning" />
        </div>
      ) : null}

      {/* Market health */}
      <div className="mt-4 rounded-xl border border-border/60 bg-[#0D1526]/60 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-medium text-foreground">Market health</span>
          <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-bold", GRADE_PILL[marketGrade])}>
            {marketGrade}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
          <div className="h-full transition-all" style={{ width: `${marketScore}%`, background: healthColor }} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span>{market.city}: {fmtNum(market.outboundLoads)} outbound loads</span>
          <span>Lane balance: {market.laneBalance.toFixed(2)}×</span>
        </div>
      </div>

      {/* Key decision metrics */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Metric
          label="Net Profit"
          value={fmtUSD(netProfit)}
          valueClass={netProfit >= 0 ? "text-[#10B981] font-bold" : "text-[#EF4444] font-bold"}
        />
        <div className="rounded-lg border border-border/60 bg-[#0D1526]/60 p-3">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Market Score</div>
          <div className="mt-1 flex items-center gap-2">
            <span className="font-mono text-xl text-foreground">{Math.round(marketScore)}/100</span>
            <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", GRADE_PILL[marketGrade])}>
              {marketGrade}
            </span>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          disabled={assigning}
          onClick={() => onAssign?.(load)}
          className="flex-1 gap-2 bg-[#10B981] text-white hover:bg-[#10B981]/90 disabled:opacity-70"
        >
          <Check className="size-4" />
          {assigning ? `Dispatching to ${driverName}…` : `Assign to ${driverName}`}
        </Button>
        <Button type="button" variant="outline" className="border-border/60 sm:w-32" disabled={assigning}>
          Skip
        </Button>
      </div>
    </Card>
  );
}

function Metric({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-[#0D1526]/60 p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={cn("mt-1 font-mono text-xl", valueClass)}>{value}</div>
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
      <span className={cn("font-mono text-foreground", tone === "warning" && "text-[#F97316]")}>
        {fmtUSD(value)}
      </span>
    </div>
  );
}

/* ─────────────── Pipeline progress ─────────────── */

function PipelineProgress({
  stages,
  className,
}: {
  stages: Array<{ label: string; state: AgentState }>;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      {stages.map((s, i) => {
        const isComplete = s.state === "complete";
        const isActive = s.state === "active";
        const stepNum = i + 1;

        return (
          <div key={s.label} className="flex flex-1 items-center gap-2">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={cn(
                  "grid size-8 place-items-center rounded-full text-xs font-bold transition-colors",
                  isComplete && "bg-[#10B981] text-white",
                  isActive && "bg-[#F97316] text-white animate-pulse",
                  !isComplete && !isActive && "border-2 border-white/20 text-muted-foreground",
                )}
              >
                {isComplete ? <Check className="size-4" strokeWidth={3} /> : isActive ? null : stepNum}
              </div>
              <span className="whitespace-nowrap text-[11px] text-muted-foreground">{s.label}</span>
            </div>
            {i < stages.length - 1 ? (
              <div
                className={cn(
                  "mb-5 h-0.5 flex-1 transition-colors",
                  isComplete ? "bg-[#10B981]" : "bg-border",
                )}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
