import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DollarSign, TrendingUp, Package, Gauge } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { api } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fmtNum, fmtUSD } from "@/lib/format";
import { rechartsTooltipProps } from "@/lib/recharts-tooltip";
import { cn } from "@/lib/utils";
import type { RevenuePeriod, CostSlice } from "@/lib/api/types";

const periodQ = (p: RevenuePeriod) =>
  queryOptions({ queryKey: ["revenue-period", p], queryFn: () => api.getRevenuePeriod(p) });
const driverQ = (p: RevenuePeriod) =>
  queryOptions({ queryKey: ["revenue-driver", p], queryFn: () => api.getDriverRevenue(p) });
const costsQ = () => queryOptions({ queryKey: ["cost-breakdown"], queryFn: () => api.getCostBreakdown() });
const historyQ = () => queryOptions({ queryKey: ["load-history"], queryFn: () => api.getLoadHistory() });
const atriQ = () => queryOptions({ queryKey: ["atri"], queryFn: () => api.getAtriCosts() });

export const Route = createFileRoute("/revenue")({
  head: () => ({
    meta: [
      { title: "Revenue · MileMind" },
      { name: "description", content: "Period KPIs, per-driver revenue, cost breakdown, load history, and ATRI 2025 cost benchmarks." },
    ],
  }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(periodQ("week"));
    context.queryClient.ensureQueryData(driverQ("week"));
    context.queryClient.ensureQueryData(costsQ());
    context.queryClient.ensureQueryData(historyQ());
    context.queryClient.ensureQueryData(atriQ());
  },
  component: RevenuePage,
});

const PERIOD_TABS: Array<{ id: RevenuePeriod; label: string }> = [
  { id: "today", label: "Today" },
  { id: "week", label: "This Week" },
  { id: "month", label: "This Month" },
  { id: "ytd", label: "YTD" },
];

const STATUS_PILL: Record<string, string> = {
  Delivered: "bg-[#10B981]/15 text-[#10B981] ring-1 ring-[#10B981]/30",
  "In Transit": "bg-[#3B82F6]/15 text-[#3B82F6] ring-1 ring-[#3B82F6]/30",
  Cancelled: "bg-[#EF4444]/15 text-[#EF4444] ring-1 ring-[#EF4444]/30",
};

function RevenuePage() {
  const [period, setPeriod] = useState<RevenuePeriod>("week");
  const { data: kpis } = useSuspenseQuery(periodQ(period));
  const { data: byDriver } = useSuspenseQuery(driverQ(period));
  const { data: costs } = useSuspenseQuery(costsQ());
  const { data: history } = useSuspenseQuery(historyQ());
  const { data: atri } = useSuspenseQuery(atriQ());

  const totalAtri = atri.reduce((s, r) => s + r.perMile, 0);

  const totalCost = costs.reduce((sum, c) => sum + c.amount, 0);

  return (
    <AppShell>
      <PageHeader
        title="Revenue analytics"
        description="Period-over-period revenue, profit and cost performance across the fleet."
      />

      <div className="space-y-6 p-4 md:p-8">
        <div className="inline-flex rounded-lg border border-border/60 bg-card p-1">
          {PERIOD_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPeriod(t.id)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
                period === t.id
                  ? "bg-[#F97316] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Total Revenue" value={fmtUSD(kpis.totalRevenue)} delta={kpis.revenueDelta} icon={DollarSign} tone="primary" />
          <KpiCard label="Net Profit" value={fmtUSD(kpis.netProfit)} delta={kpis.profitDelta} icon={TrendingUp} tone="success" />
          <KpiCard label="Loads Completed" value={fmtNum(kpis.loadsCompleted)} delta={kpis.loadsDelta} icon={Package} tone="warning" />
          <KpiCard label="Avg $/Load" value={fmtUSD(kpis.avgPerLoad)} delta={kpis.avgDelta} icon={Gauge} tone="primary" />
        </section>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="border-border/60 bg-card p-5 shadow-none lg:col-span-2">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-foreground">Revenue by driver</h2>
              <p className="text-xs text-muted-foreground">{PERIOD_TABS.find((t) => t.id === period)?.label}</p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer>
                <BarChart data={byDriver} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="driver" stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="#64748B"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    {...rechartsTooltipProps()}
                    formatter={(v: number) => fmtUSD(v)}
                  />
                  <Bar dataKey="revenue" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="border-border/60 bg-card p-5 shadow-none">
            <h2 className="text-base font-semibold text-foreground">Cost breakdown</h2>
            <p className="text-xs text-muted-foreground">Share of total operating cost</p>
            <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-center">
              <div className="mx-auto h-52 w-full max-w-[220px] shrink-0 lg:mx-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={costs} dataKey="amount" nameKey="category" innerRadius={50} outerRadius={78} paddingAngle={2} stroke="none">
                      {costs.map((c) => <Cell key={c.category} fill={c.color} />)}
                    </Pie>
                    <Tooltip
                      {...rechartsTooltipProps()}
                      formatter={(v: number, _name: string, props: { payload?: CostSlice }) => {
                        const pct = totalCost > 0 ? ((v / totalCost) * 100).toFixed(1) : "0.0";
                        return [`${fmtUSD(v)} (${pct}%)`, props.payload?.category ?? ""];
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="flex-1 space-y-2.5 text-sm">
                {costs.map((c) => {
                  const pct = totalCost > 0 ? (c.amount / totalCost) * 100 : 0;
                  return (
                    <li key={c.category} className="flex items-center justify-between gap-4">
                      <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
                        <span className="size-3 shrink-0 rounded-sm" style={{ background: c.color }} />
                        <span className="truncate">{c.category}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="font-medium text-foreground">{fmtUSD(c.amount)}</span>
                        <span className="ml-2 text-xs text-muted-foreground">{pct.toFixed(1)}%</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </Card>
        </section>

        <Card className="border-border/60 bg-card p-0 shadow-none">
          <div className="border-b border-border/60 px-5 py-4">
            <h2 className="text-base font-semibold text-foreground">Load history</h2>
            <p className="text-xs text-muted-foreground">Most recent completed and in-flight loads</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="px-5 py-3 text-left font-medium">Load ID</th>
                  <th className="px-5 py-3 text-left font-medium">Date</th>
                  <th className="px-5 py-3 text-left font-medium">Driver</th>
                  <th className="px-5 py-3 text-left font-medium">Lane</th>
                  <th className="px-5 py-3 text-right font-medium">Miles</th>
                  <th className="px-5 py-3 text-right font-medium">Revenue</th>
                  <th className="px-5 py-3 text-right font-medium">Profit</th>
                  <th className="px-5 py-3 text-center font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {history.map((r) => (
                  <tr key={r.id} className="border-b border-border/40 last:border-0 hover:bg-secondary/40">
                    <td className="px-5 py-3 font-mono text-muted-foreground">{r.id}</td>
                    <td className="px-5 py-3 text-muted-foreground">{r.date}</td>
                    <td className="px-5 py-3 text-foreground">{r.driver}</td>
                    <td className="px-5 py-3 text-foreground">{r.lane}</td>
                    <td className="px-5 py-3 text-right text-muted-foreground">{fmtNum(r.miles)}</td>
                    <td className="px-5 py-3 text-right text-foreground">{fmtUSD(r.revenue)}</td>
                    <td className="px-5 py-3 text-right font-medium text-[#10B981]">{fmtUSD(r.profit)}</td>
                    <td className="px-5 py-3 text-center">
                      <Badge className={cn("border-0 font-medium", STATUS_PILL[r.status])}>{r.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="border-border/60 bg-card p-0 shadow-none">
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">ATRI 2025 cost per mile</h2>
              <p className="text-xs text-muted-foreground">American Transportation Research Institute — industry benchmarks</p>
            </div>
            <span className="font-mono text-sm text-foreground">
              Total <span className="text-[#F97316]">${totalAtri.toFixed(3)}/mi</span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="px-5 py-3 text-left font-medium">Cost category</th>
                  <th className="px-5 py-3 text-right font-medium">$/mile</th>
                  <th className="px-5 py-3 text-right font-medium">Share</th>
                  <th className="px-5 py-3 text-left font-medium">Distribution</th>
                </tr>
              </thead>
              <tbody>
                {atri.map((r) => (
                  <tr key={r.category} className="border-b border-border/40 last:border-0 hover:bg-secondary/40">
                    <td className="px-5 py-3 text-foreground">{r.category}</td>
                    <td className="px-5 py-3 text-right font-mono text-foreground">${r.perMile.toFixed(3)}</td>
                    <td className="px-5 py-3 text-right text-muted-foreground">{r.share.toFixed(1)}%</td>
                    <td className="px-5 py-3">
                      <div className="h-1.5 w-full max-w-[260px] overflow-hidden rounded-full bg-secondary">
                        <div className="h-full bg-[#F97316]" style={{ width: `${(r.share / 35) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
