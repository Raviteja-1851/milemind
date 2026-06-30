export const fmtUSD = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export const fmtUSDc = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

export const fmtNum = (n: number) => new Intl.NumberFormat("en-US").format(n);

export const fmtMiles = (n: number) => `${fmtNum(n)} mi`;

export const fmtDelta = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;

export const statusLabel: Record<string, string> = {
  driving: "Driving",
  available: "Available",
  resting: "Resting (HOS)",
  off_duty: "Off duty",
};
