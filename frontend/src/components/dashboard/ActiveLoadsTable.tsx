import { ArrowRight } from "lucide-react";
import type { Load } from "@/lib/api/types";
import { fmtMiles, fmtUSD } from "@/lib/format";
import { Badge } from "@/components/ui/badge";

export function ActiveLoadsTable({ loads }: { loads: Load[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border/60 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <th className="px-4 py-3 font-medium">Lane</th>
            <th className="px-4 py-3 font-medium">Equipment</th>
            <th className="px-4 py-3 font-medium">Miles</th>
            <th className="px-4 py-3 font-medium">Rate</th>
            <th className="px-4 py-3 font-medium">RPM</th>
            <th className="px-4 py-3 font-medium">Profit</th>
            <th className="px-4 py-3 font-medium">Broker</th>
          </tr>
        </thead>
        <tbody>
          {loads.map((l) => (
            <tr key={l.id} className="border-b border-border/40 last:border-0 hover:bg-secondary/40">
              <td className="px-4 py-3">
                <div className="flex items-center gap-2 text-foreground">
                  <span>{l.origin}</span>
                  <ArrowRight className="size-3 text-muted-foreground" />
                  <span>{l.destination}</span>
                </div>
              </td>
              <td className="px-4 py-3">
                <Badge variant="outline" className="border-border/60 text-muted-foreground">
                  {l.equipment}
                </Badge>
              </td>
              <td className="px-4 py-3 font-mono text-foreground">{fmtMiles(l.miles)}</td>
              <td className="px-4 py-3 font-mono text-foreground">{fmtUSD(l.rate)}</td>
              <td className="px-4 py-3 font-mono text-foreground">${l.rpm.toFixed(2)}</td>
              <td className="px-4 py-3 font-mono text-[var(--success)]">{fmtUSD(l.profit)}</td>
              <td className="px-4 py-3 text-muted-foreground">{l.broker}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
