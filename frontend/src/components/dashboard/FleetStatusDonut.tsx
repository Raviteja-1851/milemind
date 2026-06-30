import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { FleetStatusSlice } from "@/lib/api/types";
import { statusLabel } from "@/lib/format";
import { rechartsTooltipProps } from "@/lib/recharts-tooltip";

const colors: Record<string, string> = {
  driving: "#3B82F6",
  available: "#10B981",
  resting: "#F59E0B",
  off_duty: "#475569",
};

export function FleetStatusDonut({ data }: { data: FleetStatusSlice[] }) {
  const total = data.reduce((a, b) => a + b.count, 0);
  return (
    <div className="flex items-center gap-6">
      <div className="relative h-40 w-40">
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data}
              dataKey="count"
              nameKey="status"
              innerRadius={50}
              outerRadius={72}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((d) => (
                <Cell key={d.status} fill={colors[d.status]} />
              ))}
            </Pie>
            <Tooltip
              {...rechartsTooltipProps()}
              formatter={(v: number, _n, p) => [`${v} drivers`, statusLabel[p.payload.status]]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center">
            <div className="font-mono text-2xl font-semibold text-foreground">{total}</div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Drivers</div>
          </div>
        </div>
      </div>
      <ul className="space-y-2 text-sm">
        {data.map((d) => (
          <li key={d.status} className="flex items-center gap-2">
            <span
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: colors[d.status] }}
            />
            <span className="text-muted-foreground">{statusLabel[d.status]}</span>
            <span className="ml-auto font-mono text-foreground">{d.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
