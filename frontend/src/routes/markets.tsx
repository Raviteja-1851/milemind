import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, MapPin } from "lucide-react";

import { api } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UsGradeMap } from "@/components/markets/UsGradeMap";
import { fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MarketGrade } from "@/lib/api/types";

const marketsQ = () => ({
  queryKey: ["us-markets"] as const,
  queryFn: () => api.getUsMarkets(),
});

const stateGradesQ = () => ({
  queryKey: ["state-grades"] as const,
  queryFn: () => api.getStateGrades(),
});

export const Route = createFileRoute("/markets")({
  head: () => ({
    meta: [
      { title: "Markets · MileMind" },
      { name: "description", content: "Top 10 U.S. freight markets ranked by outbound load volume, rate per mile, and lane balance." },
    ],
  }),
  component: MarketsPage,
});

const GRADE_PILL: Record<MarketGrade, string> = {
  A: "bg-[#10B981]/15 text-[#10B981] ring-1 ring-[#10B981]/30",
  B: "bg-[#F59E0B]/15 text-[#F59E0B] ring-1 ring-[#F59E0B]/30",
  C: "bg-[#F97316]/15 text-[#F97316] ring-1 ring-[#F97316]/30",
  D: "bg-[#EF4444]/15 text-[#EF4444] ring-1 ring-[#EF4444]/30",
};

function MarketsTableSkeleton() {
  return (
    <>
      {Array.from({ length: 10 }).map((_, i) => (
        <tr key={i} className="border-b border-border/40 last:border-0">
          <td className="px-5 py-3"><Skeleton className="h-4 w-8" /></td>
          <td className="px-5 py-3"><Skeleton className="h-4 w-28" /></td>
          <td className="px-5 py-3"><Skeleton className="h-4 w-10" /></td>
          <td className="px-5 py-3"><Skeleton className="ml-auto h-4 w-16" /></td>
          <td className="px-5 py-3"><Skeleton className="ml-auto h-4 w-12" /></td>
          <td className="px-5 py-3"><Skeleton className="ml-auto h-4 w-10" /></td>
          <td className="px-5 py-3"><Skeleton className="mx-auto size-7 rounded-md" /></td>
          <td className="px-5 py-3"><Skeleton className="ml-auto h-8 w-28" /></td>
        </tr>
      ))}
    </>
  );
}

function MarketsPage() {
  const { data: markets = [], isLoading, isError } = useQuery(marketsQ());
  const {
    data: stateGrades = [],
    isLoading: gradesLoading,
    isError: gradesError,
  } = useQuery(stateGradesQ());

  const highlights = stateGrades.map((s) => ({
    state: s.state,
    grade: s.grade,
    city: s.city,
    score: s.marketScore,
  }));
  const mapLoading = gradesLoading;
  const mapError = gradesError;

  return (
    <AppShell>
      <PageHeader
        title="Top U.S. markets"
        description="Ranked by outbound volume and lane balance · updated hourly from DAT and Truckstop feeds."
      />

      <div className="space-y-6 p-4 md:p-8">
        <Card className="border-border/60 bg-card p-0 shadow-none">
          <div className="border-b border-border/60 px-5 py-4">
            <h2 className="text-base font-semibold text-foreground">Top 10 markets · this week</h2>
            <p className="text-xs text-muted-foreground">
              {isLoading
                ? "Loading top markets…"
                : "Lane balance = outbound loads ÷ inbound trucks (higher is better)"}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="px-5 py-3 text-left font-medium">Rank</th>
                  <th className="px-5 py-3 text-left font-medium">City</th>
                  <th className="px-5 py-3 text-left font-medium">State</th>
                  <th className="px-5 py-3 text-right font-medium">Outbound Loads</th>
                  <th className="px-5 py-3 text-right font-medium">Avg $/Mile</th>
                  <th className="px-5 py-3 text-right font-medium">Lane Balance</th>
                  <th className="px-5 py-3 text-center font-medium">Grade</th>
                  <th className="px-5 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <MarketsTableSkeleton />
                ) : isError ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-12 text-center text-sm text-muted-foreground">
                      Unable to load markets — check backend connection
                    </td>
                  </tr>
                ) : markets.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-12 text-center text-sm text-muted-foreground">
                      No market data available yet
                    </td>
                  </tr>
                ) : (
                  markets.map((m) => (
                    <tr key={m.rank} className="border-b border-border/40 last:border-0 hover:bg-secondary/40">
                      <td className="px-5 py-3 font-mono text-muted-foreground">#{m.rank}</td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2 font-medium text-foreground">
                          <MapPin className="size-3.5 text-muted-foreground" />
                          {m.city}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-muted-foreground">{m.stateName}</td>
                      <td className="px-5 py-3 text-right text-foreground">{fmtNum(m.outboundLoads)}</td>
                      <td className="px-5 py-3 text-right font-mono text-foreground">${m.avgRpm.toFixed(2)}</td>
                      <td className="px-5 py-3 text-right">
                        <span className={cn("font-mono text-xs", m.laneBalance >= 1 ? "text-[#10B981]" : "text-[#EF4444]")}>
                          {m.laneBalance.toFixed(2)}×
                        </span>
                      </td>
                      <td className="px-5 py-3 text-center">
                        <span className={cn("inline-grid size-7 place-items-center rounded-md text-xs font-bold", GRADE_PILL[m.grade])}>
                          {m.grade}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button
                          asChild
                          size="sm"
                          variant="ghost"
                          className="gap-1.5 text-[#F97316] hover:bg-[#F97316]/10 hover:text-[#F97316]"
                        >
                          <Link to="/find-load">
                            Find Loads Here <ArrowRight className="size-3.5" />
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="border-border/60 bg-card p-5 shadow-none">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-foreground">Market grade map</h2>
              <p className="text-xs text-muted-foreground">U.S. states colored by freight grade from load database</p>
            </div>
          </div>
          {mapLoading ? (
            <Skeleton className="h-64 w-full rounded-xl" />
          ) : mapError ? (
            <div className="grid h-64 place-items-center rounded-xl border border-dashed border-border/60 text-sm text-muted-foreground">
              Unable to load markets — check backend connection
            </div>
          ) : (
            <UsGradeMap highlights={highlights} />
          )}
        </Card>
      </div>
    </AppShell>
  );
}
