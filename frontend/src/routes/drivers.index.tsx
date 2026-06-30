import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Search, UserPlus } from "lucide-react";

import { api } from "@/lib/api";
import type { DriverStatus } from "@/lib/api/types";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusPill } from "@/components/common/StatusPill";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { fmtMiles, fmtUSD } from "@/lib/format";
import { cn } from "@/lib/utils";

const driversQ = () => queryOptions({ queryKey: ["drivers"], queryFn: () => api.getDrivers() });

export const Route = createFileRoute("/drivers/")({
  head: () => ({
    meta: [
      { title: "Drivers · MileMind" },
      { name: "description", content: "Manage your driver roster, HOS, and assignments." },
    ],
  }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(driversQ());
  },
  component: DriversPage,
});

const filters: Array<{ key: "all" | DriverStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "driving", label: "Driving" },
  { key: "available", label: "Available" },
  { key: "resting", label: "Resting" },
  { key: "off_duty", label: "Off duty" },
];

function DriversPage() {
  const { data: drivers } = useSuspenseQuery(driversQ());
  const [filter, setFilter] = useState<(typeof filters)[number]["key"]>("all");
  const [q, setQ] = useState("");

  const visible = useMemo(() => {
    return drivers.filter((d) => {
      if (filter !== "all" && d.status !== filter) return false;
      if (q && !`${d.name} ${d.truck} ${d.location}`.toLowerCase().includes(q.toLowerCase()))
        return false;
      return true;
    });
  }, [drivers, filter, q]);

  const onDuty = useMemo(
    () => drivers.filter((d) => d.status === "available" || d.status === "driving").length,
    [drivers],
  );

  const onHosReset = useMemo(
    () => drivers.filter((d) => d.status === "resting").length,
    [drivers],
  );

  return (
    <AppShell>
      <PageHeader
        title="Drivers"
        description={`${drivers.length} drivers · ${onDuty} on duty · ${onHosReset} on HOS reset`}
        actions={
          <Button className="gap-2">
            <UserPlus className="size-4" />
            Add driver
          </Button>
        }
      />

      <div className="space-y-4 p-4 md:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name, truck, location…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="border-border/60 bg-card pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-lg border border-border/60 bg-card p-1">
            {filters.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  filter === f.key
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <Card className="border-border/60 bg-card p-0 shadow-none">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="px-5 py-3 font-medium">Driver</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Truck</th>
                  <th className="px-5 py-3 font-medium">Location</th>
                  <th className="px-5 py-3 font-medium">HOS left</th>
                  <th className="px-5 py-3 font-medium">Weekly miles</th>
                  <th className="px-5 py-3 font-medium">Weekly revenue</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {visible.map((d) => (
                  <tr
                    key={d.id}
                    className="border-b border-border/40 last:border-0 hover:bg-secondary/40"
                  >
                    <td className="px-5 py-3">
                      <Link to="/drivers/$id" params={{ id: d.id }} className="flex items-center gap-3">
                        <Avatar className="size-9">
                          <AvatarFallback className="bg-primary/15 text-xs text-primary">
                            {d.initials}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="font-medium text-foreground">{d.name}</div>
                          <div className="text-xs text-muted-foreground">★ {d.rating.toFixed(1)}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-5 py-3"><StatusPill status={d.status} /></td>
                    <td className="px-5 py-3 font-mono text-foreground">{d.truck}</td>
                    <td className="px-5 py-3 text-muted-foreground">{d.location}</td>
                    <td className="px-5 py-3 font-mono text-foreground">{d.hoursRemaining.toFixed(1)} h</td>
                    <td className="px-5 py-3 font-mono text-foreground">{fmtMiles(d.weeklyMiles)}</td>
                    <td className="px-5 py-3 font-mono text-[var(--success)]">{fmtUSD(d.weeklyRevenue)}</td>
                    <td className="px-5 py-3 text-right">
                      <Button asChild variant="ghost" size="sm" className="text-primary">
                        <Link to="/drivers/$id" params={{ id: d.id }}>Open</Link>
                      </Button>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-12 text-center text-sm text-muted-foreground">
                      No drivers match those filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
