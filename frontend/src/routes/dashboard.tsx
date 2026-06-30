import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { DollarSign, Package, Users, Gauge, Download } from "lucide-react";

import { api } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { RevenueChart } from "@/components/dashboard/RevenueChart";
import { FleetStatusDonut } from "@/components/dashboard/FleetStatusDonut";
import { ActiveLoadsTable } from "@/components/dashboard/ActiveLoadsTable";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fmtUSD } from "@/lib/format";

const kpiQ = () => queryOptions({ queryKey: ["kpis"], queryFn: () => api.getKpis() });
const revQ = () => queryOptions({ queryKey: ["revenue"], queryFn: () => api.getRevenueSeries() });
const fleetQ = () => queryOptions({ queryKey: ["fleet-status"], queryFn: () => api.getFleetStatus() });
const loadsQ = () => queryOptions({ queryKey: ["active-loads"], queryFn: () => api.getActiveLoads() });

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard · MileMind" },
      { name: "description", content: "Live fleet revenue, driver status, and active load board." },
    ],
  }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(kpiQ());
    context.queryClient.ensureQueryData(revQ());
    context.queryClient.ensureQueryData(fleetQ());
    context.queryClient.ensureQueryData(loadsQ());
  },
  component: DashboardPage,
});

function DashboardPage() {
  const { data: kpis } = useSuspenseQuery(kpiQ());
  const { data: revenue } = useSuspenseQuery(revQ());
  const { data: fleet } = useSuspenseQuery(fleetQ());
  const { data: loads } = useSuspenseQuery(loadsQ());

  const exportCSV = () => {
    const rows = [
      ["Metric", "Value"],
      ["Revenue Today", kpis.revenueWeek],
      ["Active Loads", kpis.loadsActive],
      ["Drivers On Duty", kpis.driversOnDuty],
      ["Average RPM", kpis.avgRpm],
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `milemind-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AppShell>
      <PageHeader
        title="Fleet command"
        description="Week of June 22 — June 28 · all values live from dispatch."
        actions={
          <Button variant="outline" className="gap-2 border-border/60" onClick={exportCSV}>
            <Download className="size-4" />
            Export report
          </Button>
        }
      />

      <div className="space-y-6 p-4 md:p-8">
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Revenue · 7d" value={fmtUSD(kpis.revenueWeek)} delta={kpis.revenueWeekDelta} icon={DollarSign} tone="primary" />
          <KpiCard label="Active loads" value={String(kpis.loadsActive)} delta={kpis.loadsActiveDelta} icon={Package} tone="success" hint={`${kpis.loadsActiveDelta} more vs last week`} />
          <KpiCard label="Drivers on duty" value={`${kpis.driversOnDuty}/${kpis.driversTotal}`} icon={Users} tone="warning" />
          <KpiCard label="Average RPM" value={`$${kpis.avgRpm.toFixed(2)}`} delta={kpis.avgRpmDelta} icon={Gauge} tone="primary" />
        </section>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="border-border/60 bg-card p-5 shadow-none lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-foreground">Revenue vs profit</h2>
                <p className="text-xs text-muted-foreground">Last 7 days · all trucks</p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="size-2 rounded-sm bg-primary" /> Revenue
                </span>
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="size-2 rounded-sm bg-[var(--success)]" /> Profit
                </span>
              </div>
            </div>
            <RevenueChart data={revenue} />
          </Card>

          <Card className="border-border/60 bg-card p-5 shadow-none">
            <h2 className="mb-4 text-base font-semibold text-foreground">Fleet status</h2>
            <FleetStatusDonut data={fleet} />
          </Card>
        </section>

        <section>
          <Card className="border-border/60 bg-card p-0 shadow-none">
            <div className="flex items-center justify-between border-b border-border/60 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-foreground">Active loads</h2>
                <p className="text-xs text-muted-foreground">Currently dispatched · {loads.length} in transit</p>
              </div>
              <Button variant="ghost" size="sm" className="text-primary">View all</Button>
            </div>
            <ActiveLoadsTable loads={loads} />
          </Card>
        </section>
      </div>
    </AppShell>
  );
}
