import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, MapPin, Phone, Truck } from "lucide-react";

import { api } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusPill } from "@/components/common/StatusPill";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { fmtMiles, fmtUSD } from "@/lib/format";

const driverQ = (id: string) =>
  queryOptions({ queryKey: ["driver", id], queryFn: () => api.getDriver(id) });

export const Route = createFileRoute("/drivers/$id")({
  head: ({ params }) => ({
    meta: [{ title: `Driver ${params.id} · MileMind` }],
  }),
  loader: async ({ context, params }) => {
    const d = await context.queryClient.ensureQueryData(driverQ(params.id));
    if (!d) throw notFound();
  },
  component: DriverDetailPage,
  notFoundComponent: () => (
    <AppShell>
      <div className="p-8 text-sm text-muted-foreground">Driver not found.</div>
    </AppShell>
  ),
});

function DriverDetailPage() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(driverQ(id));
  if (!data) return null;

  return (
    <AppShell>
      <PageHeader
        title={data.name}
        description={`${data.truck} · ${data.location}`}
        actions={
          <Button asChild variant="outline" className="gap-2 border-border/60">
            <Link to="/drivers"><ArrowLeft className="size-4" /> Back</Link>
          </Button>
        }
      />
      <div className="grid gap-6 p-4 md:grid-cols-3 md:p-8">
        <Card className="border-border/60 bg-card p-6 shadow-none md:col-span-1">
          <div className="flex items-center gap-4">
            <Avatar className="size-14">
              <AvatarFallback className="bg-primary/15 text-primary">{data.initials}</AvatarFallback>
            </Avatar>
            <div>
              <div className="text-lg font-semibold text-foreground">{data.name}</div>
              <div className="mt-1"><StatusPill status={data.status} /></div>
            </div>
          </div>
          <ul className="mt-6 space-y-3 text-sm">
            <li className="flex items-center gap-2 text-muted-foreground">
              <Truck className="size-4" /> {data.truck}
            </li>
            <li className="flex items-center gap-2 text-muted-foreground">
              <MapPin className="size-4" /> {data.location}
            </li>
            <li className="flex items-center gap-2 text-muted-foreground">
              <Phone className="size-4" /> (555) 010-{data.id.slice(-2)}24
            </li>
          </ul>
        </Card>

        <Card className="border-border/60 bg-card p-6 shadow-none md:col-span-2">
          <h2 className="text-base font-semibold text-foreground">This week</h2>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="HOS left" value={`${data.hoursRemaining.toFixed(1)} h`} />
            <Stat label="Miles" value={fmtMiles(data.weeklyMiles)} />
            <Stat label="Revenue" value={fmtUSD(data.weeklyRevenue)} tone="success" />
            <Stat label="Rating" value={`★ ${data.rating.toFixed(1)}`} />
          </div>
          <div className="mt-6 rounded-lg border border-border/60 bg-[var(--surface)] p-4 text-sm text-muted-foreground">
            {data.assignedLoadId
              ? `Currently dispatched on load ${data.assignedLoadId}.`
              : "No active load. Ready for assignment from Find Load."}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-1 font-mono text-lg font-semibold ${tone === "success" ? "text-[var(--success)]" : "text-foreground"}`}>
        {value}
      </div>
    </div>
  );
}
