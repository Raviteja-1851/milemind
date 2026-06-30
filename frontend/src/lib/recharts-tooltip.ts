import type { CSSProperties } from "react";

/** Shared Recharts Tooltip styling for dark UI — readable on navy backgrounds. */
export const RECHARTS_TOOLTIP_CONTENT_STYLE: CSSProperties = {
  backgroundColor: "#0D1526",
  border: "1px solid #1a2540",
  borderRadius: 8,
  padding: "8px 12px",
  color: "#FFFFFF",
  fontSize: 13,
  boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
};

export const RECHARTS_TOOLTIP_ITEM_STYLE: CSSProperties = {
  color: "#FFFFFF",
};

export const RECHARTS_TOOLTIP_LABEL_STYLE: CSSProperties = {
  color: "#94A3B8",
};

export function rechartsTooltipProps() {
  return {
    contentStyle: RECHARTS_TOOLTIP_CONTENT_STYLE,
    itemStyle: RECHARTS_TOOLTIP_ITEM_STYLE,
    labelStyle: RECHARTS_TOOLTIP_LABEL_STYLE,
  };
}
