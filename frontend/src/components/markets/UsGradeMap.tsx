import type { MarketGrade } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/**
 * Lightweight US tile map (geographic-ish grid). Each state is a cell labeled
 * with its USPS abbreviation. Highlighted states are colored by grade.
 */
const GRID: Array<Array<string | null>> = [
  // 0    1     2     3     4     5     6     7     8     9    10
  [null, null, null, null, null, null, null, null, null, null, "ME"],
  ["AK", null, null, null, null, null, null, null, "VT", "NH", "MA"],
  [null, "WA", "ID", "MT", "ND", "MN", "WI", "MI", "NY", "MA", "RI"],
  [null, "OR", "NV", "WY", "SD", "IA", "IL", "IN", "OH", "PA", "NJ"],
  [null, "CA", "UT", "CO", "NE", "MO", "KY", "WV", "VA", "MD", "DE"],
  [null, null, "AZ", "NM", "KS", "AR", "TN", "NC", "SC", "DC", null],
  ["HI", null, null, null, "OK", "LA", "MS", "AL", "GA", null, null],
  [null, null, null, null, "TX", null, null, null, null, "FL", null],
];

const GRADE_BG: Record<MarketGrade, string> = {
  A: "bg-[#10B981] text-[#04140C]",
  B: "bg-[#F59E0B] text-[#1A1004]",
  C: "bg-[#F97316] text-[#180A03]",
  D: "bg-[#EF4444] text-[#1A0606]",
};

export interface StateGrade {
  state: string;
  grade: MarketGrade;
  city: string;
  score?: number;
}

export function UsGradeMap({ highlights }: { highlights: StateGrade[] }) {
  const map = new Map<string, StateGrade>();
  for (const h of highlights) map.set(h.state, h);

  return (
    <div className="w-full">
      <div className="flex flex-col gap-1.5">
        {GRID.map((row, r) => (
          <div key={r} className="flex gap-1.5">
            {row.map((abbr, c) => {
              if (!abbr) return <div key={c} className="size-10 shrink-0" aria-hidden />;
              const hit = map.get(abbr);
              const grade = hit?.grade ?? "D";
              return (
                <div
                  key={c}
                  title={
                    hit
                      ? `${hit.city}, ${abbr} · Grade ${hit.grade}${hit.score != null ? ` · ${hit.score}/100` : ""}`
                      : `${abbr} · Grade D`
                  }
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-md text-[10px] font-semibold transition-colors",
                    GRADE_BG[grade],
                  )}
                >
                  {abbr}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <LegendDot color="#10B981" label="A · top performing" />
        <LegendDot color="#F59E0B" label="B · strong" />
        <LegendDot color="#F97316" label="C · balanced" />
        <LegendDot color="#EF4444" label="D · soft" />
      </div>
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}
