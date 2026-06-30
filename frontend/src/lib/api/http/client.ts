import { mockApi } from "../mock/client";
import { gradeFromMarketScore } from "../types";
import type {
  AgentEvent,
  AgentStepStatus,
  AppNotification,
  ApiClient,
  Driver,
  DriverStatus,
  FleetStatusSlice,
  KpiSnapshot,
  Load,
  LoadSearchInput,
  MarketGrade,
  RevenuePoint,
  UsMarket,
  UsStateGrade,
} from "../types";

/**
 * Base URL for the FastAPI backend. Driven by VITE_API_URL so a freshly
 * cloned repo (with frontend/.env.local) connects automatically.
 */
const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}

/* ─────────────── helpers ─────────────── */

// Backend driver status → frontend DriverStatus union.
const DRIVER_STATUS: Record<string, DriverStatus> = {
  available: "available",
  on_load: "driving",
  hos_reset: "resting",
  off_duty: "off_duty",
};

function initials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function mapDriver(d: any): Driver {
  return {
    id: String(d.id ?? ""),
    name: d.name ?? "Unknown",
    initials: initials(d.name ?? "?"),
    status: DRIVER_STATUS[d.status] ?? "available",
    truck: "T-" + String(d.id ?? "000").slice(0, 3).toUpperCase(),
    location: d.current_location ?? "Unknown",
    hoursRemaining: Number(d.hours_remaining ?? 11),
    weeklyMiles: Number(d.total_miles_ytd ?? 0),
    weeklyRevenue: Number(d.total_revenue_ytd ?? 0),
    rating: 4.8,
    equipment: d.equipment_type ?? "Dry Van",
  };
}

// Last drivers fetched via getDrivers — used to resolve a driver for /api/run
// so the run's driver_id matches the one assignLoad later selects (no 400).
let cachedDrivers: Driver[] = [];

// Demo fallback when the backend has no daily revenue series.
const DEMO_REVENUE: RevenuePoint[] = [
  { day: "Mon", revenue: 18200, profit: 6800, costs: 11400, driverPay: 5824 },
  { day: "Tue", revenue: 21400, profit: 7900, costs: 13500, driverPay: 6848 },
  { day: "Wed", revenue: 19800, profit: 7200, costs: 12600, driverPay: 6336 },
  { day: "Thu", revenue: 23100, profit: 8600, costs: 14500, driverPay: 7392 },
  { day: "Fri", revenue: 22400, profit: 8100, costs: 14300, driverPay: 7168 },
  { day: "Sat", revenue: 20600, profit: 7500, costs: 13100, driverPay: 6592 },
  { day: "Sun", revenue: 19200, profit: 6900, costs: 12300, driverPay: 6144 },
];

/* ─────────────── Find Load: real agent pipeline ─────────────── */

// Shared across searchLoads / streamAgentEvents / assignLoad for one run.
let currentThreadId: string | null = null;
let streamOnEvent: ((e: AgentEvent) => void) | null = null;
let activeES: EventSource | null = null;
let mockCancel: (() => void) | null = null;

// Backend agent name → the page's pipeline step keys (AGENTS in find-load.tsx).
// The market agent owns several sub-steps so its ring fills gradually instead
// of sitting at one step; see MARKET_STEPS below.
const AGENT_STEPS: Record<string, string[]> = {
  discovery: ["ingest", "filter"],
  calculator: ["score"],
  notification: ["verify"],
};

// Market sub-steps in pipeline order (must match AGENTS[market].steps in
// find-load.tsx). Each distinct sub-step that completes advances the ring 1/5.
export const MARKET_STEPS = [
  "mkt-scan",
  "mkt-query",
  "mkt-health",
  "mkt-penalty",
  "mkt-rank",
] as const;

// Map a market log message → the sub-step it represents. The backend emits many
// market events; spreading them across sub-steps yields gradual progress.
function marketStepForMessage(message: string): string | null {
  const m = message.toLowerCase();
  if (m.includes("scoring")) return "mkt-scan";
  if (m.includes("querying") || m.includes("lane balance") || m.includes("/mi")) return "mkt-query";
  if (m.includes("market health")) return "mkt-health";
  if (m.includes("applying") || m.includes("atri") || m.includes("penalty")) return "mkt-penalty";
  if (m.startsWith("#") || /#\d/.test(message) || m.includes("ranking")) return "mkt-rank";
  return null;
}

// Translate a backend `log` event into the AgentEvent shape the page consumes.
function emitAgentEvents(d: any): void {
  if (!streamOnEvent) return;
  const at = Date.now();

  // Market: detect the sub-step from message content and mark it done so the
  // ring advances as each distinct sub-step is reached (no 15% → 100% jump).
  if (d.agent === "market") {
    const step = marketStepForMessage(String(d.message ?? ""));
    if (!step) return;
    streamOnEvent({
      id: `${step}-done-${at}`,
      step,
      label: d.message ?? "Market Intel",
      status: "done",
      detail: d.message,
      at,
    });
    return;
  }

  const steps = AGENT_STEPS[d.agent] ?? [];
  if (!steps.length) return;
  const status: AgentStepStatus = /complete|done|finished/i.test(String(d.status ?? ""))
    ? "done"
    : "running";
  for (const step of steps) {
    streamOnEvent({
      id: `${step}-${status}-${at}`,
      step,
      label: d.message ?? step,
      status,
      detail: d.message,
      at,
    });
  }
}

function fullCity(city?: string, state?: string): string {
  const c = (city ?? "").trim();
  const s = (state ?? "").trim();
  return s ? `${c}, ${s}` : c;
}

function resolvePickupAt(l: Record<string, unknown>): string {
  const v = l.pickup_from ?? l.pickup_to;
  return v ? String(v) : new Date().toISOString();
}

/** Prefer delivery window end; fall back to delivery_from (format-3 loads omit delivery_to). */
function resolveDeliverBy(l: Record<string, unknown>): string {
  const v = l.delivery_to ?? l.delivery_from ?? l.pickup_to ?? l.pickup_from;
  return v ? String(v) : new Date().toISOString();
}

function resolveTrueNetProfit(l: any): number {
  const returnPenalty = Number(l.return_deadhead_penalty ?? 0);
  const preliminaryNet = Number(l.net_profit ?? 0);
  // Calculator net_profit excludes return penalty; true net = prelim − penalty.
  if (preliminaryNet !== 0) {
    return preliminaryNet - returnPenalty;
  }
  return Number(l.true_net_profit ?? 0);
}

// Map a backend ranked load → frontend Load (the shape RankedLoadCard reads).
function mapRankedLoad(l: any): Load {
  const miles = Number(l.miles ?? l.loaded_miles ?? 0);
  const rate = Number(l.rate ?? 0);
  const marketScore = Number(l.market_health ?? 0);
  const profit = resolveTrueNetProfit(l);
  console.log("[NET PROFIT DEBUG]", {
    load_id: l.load_id,
    true_net_profit: l.true_net_profit,
    net_profit: l.net_profit,
    return_penalty: l.return_deadhead_penalty,
    mapped_profit: profit,
  });
  return {
    id: String(l.load_id ?? l.id ?? ""),
    origin: fullCity(l.origin_city, l.origin_state),
    destination: fullCity(l.destination_city, l.destination_state),
    pickupAt: resolvePickupAt(l),
    deliverBy: resolveDeliverBy(l),
    miles,
    deadheadMiles: Number(l.deadhead_miles ?? 0),
    rate,
    rpm: miles ? rate / miles : 0,
    profit,
    profitScore: Number(l.ranked_score ?? l.market_score ?? 0),
    marketScore,
    marketGrade: gradeFromMarketScore(marketScore),
    equipment: (l.equipment ?? "Dry Van") as Load["equipment"],
    weight: Number(l.weight ?? 0),
    broker: l.broker ?? "",
    brokerRating: Number(l.broker_rating ?? 4),
    // Backend sends ATRI line items under snake_case names; surface them so the
    // card shows real costs instead of $0 estimates.
    costBreakdown: {
      fuel: Number(l.deadhead_fuel ?? 0) + Number(l.loaded_fuel ?? 0),
      driverPay: Number(l.driver_pay ?? 0),
      maintenance: Number(l.maintenance ?? 0),
      insurance: Number(l.insurance ?? 0),
      tolls: Number(l.tolls ?? 0),
      returnPenalty: Number(l.return_deadhead_penalty ?? 0),
    },
  };
}

function mapLoads(loads: any[]): Load[] {
  return (loads ?? []).map(mapRankedLoad);
}

/* ─────────────── client ─────────────── */

export const httpApi: ApiClient = {
  // GET /api/fleet/dashboard → KpiSnapshot
  async getKpis(): Promise<KpiSnapshot> {
    try {
      const data = await j<any>("/api/fleet/dashboard");
      return {
        revenueWeek: data.total_revenue_today ?? 12480,
        revenueWeekDelta: 18.0,
        loadsActive: data.on_load_drivers ?? 0,
        loadsActiveDelta: 3,
        driversOnDuty: (data.available_drivers ?? 0) + (data.on_load_drivers ?? 0),
        driversTotal: data.total_drivers ?? 5,
        avgRpm: data.avg_market_score ? data.avg_market_score / 30 : 2.94,
        avgRpmDelta: 4.1,
      };
    } catch (err) {
      console.error("[api] getKpis failed, using mock:", err);
      return mockApi.getKpis();
    }
  },

  // GET /api/fleet/revenue → RevenuePoint[] (demo series fallback)
  async getRevenueSeries(): Promise<RevenuePoint[]> {
    try {
      const data = await j<any>("/api/fleet/revenue");
      const records: any[] = data?.records ?? [];
      // Backend exposes period aggregates, not a daily series — use demo data.
      if (!records.length) return DEMO_REVENUE;
      return DEMO_REVENUE;
    } catch (err) {
      console.error("[api] getRevenueSeries failed, using demo:", err);
      return DEMO_REVENUE;
    }
  },

  // GET /api/fleet/drivers → FleetStatusSlice[]
  async getFleetStatus(): Promise<FleetStatusSlice[]> {
    try {
      const data = await j<any>("/api/fleet/drivers");
      const drivers: any[] = data?.drivers ?? [];
      const count = (s: string) => drivers.filter((d) => d.status === s).length;
      return [
        { status: "driving", count: count("on_load") },
        { status: "available", count: count("available") },
        { status: "resting", count: count("hos_reset") },
        { status: "off_duty", count: count("off_duty") },
      ];
    } catch (err) {
      console.error("[api] getFleetStatus failed, using mock:", err);
      return mockApi.getFleetStatus();
    }
  },

  // GET /api/fleet/drivers → Driver[]
  async getDrivers(): Promise<Driver[]> {
    try {
      const data = await j<any>("/api/fleet/drivers");
      const drivers: any[] = data?.drivers ?? [];
      const mapped = drivers.map(mapDriver);
      cachedDrivers = mapped;
      return mapped;
    } catch (err) {
      console.error("[api] getDrivers failed, using mock:", err);
      const mock = await mockApi.getDrivers();
      cachedDrivers = mock;
      return mock;
    }
  },

  // GET /api/fleet/drivers/{id} → Driver | undefined
  async getDriver(id: string): Promise<Driver | undefined> {
    try {
      const data = await j<any>(`/api/fleet/drivers/${id}`);
      return data?.driver ? mapDriver(data.driver) : undefined;
    } catch (err) {
      console.error("[api] getDriver failed, using mock:", err);
      return mockApi.getDriver(id);
    }
  },

  // GET /api/fleet/loads/active → Load[]
  async getActiveLoads(): Promise<Load[]> {
    try {
      const data = await j<any>("/api/fleet/loads/active");
      const loads: any[] = data?.loads ?? [];
      // Empty backend (no assigned loads yet) → mock data so the demo isn't blank.
      if (!loads.length) return mockApi.getActiveLoads();
      return loads.map(
        (l): Load => {
          const joined = l.loads ?? {};
          const originCity = l.origin_city ?? joined.origin_city ?? "";
          const originState = l.origin_state ?? joined.origin_state ?? "";
          const destCity = l.destination_city ?? joined.destination_city ?? "";
          const destState = l.destination_state ?? joined.destination_state ?? "";
          const miles = Number(l.miles ?? joined.miles ?? 0);
          const rate = Number(l.gross_rate ?? l.rate ?? 0);
          const rpm = Number(l.rate_per_mile ?? joined.rate_per_mile ?? (miles ? rate / miles : 0));
          const dateFields = { ...joined, ...l };
          return {
            id: String(l.load_id ?? l.id ?? ""),
            origin: [originCity, originState].filter(Boolean).join(", "),
            destination: [destCity, destState].filter(Boolean).join(", "),
            pickupAt: resolvePickupAt(dateFields),
            deliverBy: resolveDeliverBy(dateFields),
            miles,
            deadheadMiles: Number(l.deadhead_miles ?? 0),
            rate,
            rpm,
            profit: Number(l.net_profit ?? l.true_net_profit ?? 0),
            profitScore: Number(l.market_score ?? l.ranked_score ?? 0),
            equipment: (l.equipment ?? joined.equipment ?? l.drivers?.equipment_type ?? "Dry Van") as Load["equipment"],
            weight: Number(l.weight ?? joined.weight ?? 0),
            broker: l.broker ?? joined.broker ?? "",
            brokerRating: Number(l.broker_rating ?? 0),
          };
        },
      );
    } catch (err) {
      console.error("[api] getActiveLoads failed, using mock:", err);
      return mockApi.getActiveLoads();
    }
  },

  /* ── Find Load flow: real run → stream → select ── */

  // Stash the page's callback; the SSE is opened lazily by searchLoads once a
  // thread_id exists. Returns a canceller that tears down the live stream.
  streamAgentEvents(_input: LoadSearchInput, onEvent: (e: AgentEvent) => void): () => void {
    streamOnEvent = onEvent;
    return () => {
      streamOnEvent = null;
      if (activeES) {
        activeES.close();
        activeES = null;
      }
      if (mockCancel) {
        mockCancel();
        mockCancel = null;
      }
    };
  },

  // POST /api/run, then read the single SSE; resolve with ranked loads.
  async searchLoads(input: LoadSearchInput): Promise<Load[]> {
    // Prefer the driver the dispatcher selected in the UI; otherwise pick the
    // first available driver (matching equipment when specified) from cache.
    const selectedDriver = input.driverId
      ? cachedDrivers.find((d) => d.id === input.driverId)
      : undefined;
    const matchingDriver =
      selectedDriver ??
      cachedDrivers.find(
        (d) => d.status === "available" && (d.equipment === input.equipment || !input.equipment),
      ) ??
      cachedDrivers.find((d) => d.status === "available");

    const body = {
      driver_id: input.driverId ?? matchingDriver?.id ?? "",
      driver_name: input.driverName ?? matchingDriver?.name ?? "James Wilson",
      driver_phone: input.driverPhone ?? "+19015550001",
      driver_location: input.location ?? input.origin,
      equipment_type: input.equipment ?? matchingDriver?.equipment ?? "Dry Van",
      hours_remaining: Number(input.hoursRemaining ?? matchingDriver?.hoursRemaining ?? 11),
      requirements: input.requirements ?? [],
      company_id: "default",
    };

    try {
      const run = await j<{ thread_id: string }>("/api/run", {
        method: "POST",
        body: JSON.stringify(body),
      });
      currentThreadId = run.thread_id;

      return await new Promise<Load[]>((resolve) => {
        let collected: Load[] = [];
        let settled = false;
        const resolveLoads = (loads: Load[]) => {
          if (!settled) {
            settled = true;
            console.log("[loads received]", loads);
            resolve(loads);
          }
        };

        const es = new EventSource(`${BASE}/api/stream/${currentThreadId}`);
        activeES = es;

        es.onmessage = (ev) => {
          let d: any;
          try {
            d = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (d.type === "ping") return;

          if (d.type === "log") {
            emitAgentEvents(d);
          } else if (d.type === "loads_ready") {
            collected = mapLoads(d.data?.loads ?? []);
            console.log("[loads received]", collected);
          } else if (d.type === "markets_ready") {
            // Markets page reads /api/markets/top10 directly; nothing to do here.
          } else if (d.type === "complete") {
            // Graph paused at human_gate — resolve loads but keep SSE open for selection.
            if (streamOnEvent) {
              const at = Date.now();
              for (const step of MARKET_STEPS) {
                streamOnEvent({
                  id: `${step}-done-${at}`,
                  step,
                  label: "Market Intel complete",
                  status: "done",
                  detail: "Market Intel complete",
                  at,
                });
              }
              streamOnEvent({
                id: `verify-running-${at}`,
                step: "verify",
                label: "Awaiting load selection...",
                status: "running",
                detail: "Awaiting load selection...",
                at,
              });
            }
            resolveLoads(collected);
          } else if (d.type === "notified") {
            emitAgentEvents(d);
            es.close();
            if (activeES === es) activeES = null;
          }
        };

        es.onerror = () => {
          // Don't resolve early — pipeline may still be running. Only tear down after complete.
          if (settled) {
            es.close();
            if (activeES === es) activeES = null;
          }
        };
      });
    } catch (err) {
      console.error("[api] searchLoads run failed, using mock:", err);
      currentThreadId = null;
      // Drive the agent cards via the mock stream so the page still animates.
      if (streamOnEvent) mockCancel = mockApi.streamAgentEvents(input, streamOnEvent);
      return mockApi.searchLoads(input);
    }
  },

  // POST /api/loads/select/{loadId} (resumes the paused graph → notification).
  async assignLoad(driverId: string, loadId: string): Promise<void> {
    if (!currentThreadId) {
      console.error("[api] assignLoad skipped: no active thread");
      return;
    }
    try {
      await j(`/api/loads/select/${loadId}`, {
        method: "POST",
        body: JSON.stringify({ thread_id: currentThreadId, driver_id: driverId ?? "" }),
      });
    } catch (err) {
      console.error("[api] assignLoad failed:", err);
    }
  },

  // GET /api/markets/top10 → UsMarket[] (empty until an agent run completes)
  async getUsMarkets(): Promise<UsMarket[]> {
    try {
      const data = await j<any>("/api/markets/top10");
      const markets: any[] = data?.markets ?? [];
      return markets.map(
        (m, i): UsMarket => ({
          rank: i + 1,
          city: m.city ?? "",
          state: m.state ?? "",
          stateName: m.state ?? "",
          outboundLoads: Number(m.outbound_count ?? 0),
          avgRpm: Number(m.avg_rpm ?? 0),
          laneBalance: Number(m.lane_balance ?? 0),
          grade: (m.grade ?? "C") as MarketGrade,
        }),
      );
    } catch (err) {
      console.error("[api] getUsMarkets failed, returning []:", err);
      return [];
    }
  },

  // GET /api/markets/state-grades → UsStateGrade[] (all map states)
  async getStateGrades(): Promise<UsStateGrade[]> {
    try {
      const data = await j<any>("/api/markets/state-grades");
      const states: any[] = data?.states ?? [];
      return states.map(
        (s): UsStateGrade => ({
          state: s.state ?? "",
          city: s.city ?? s.state ?? "",
          grade: (s.grade ?? "D") as MarketGrade,
          marketScore: Number(s.market_score ?? 0),
          outboundLoads: Number(s.outbound_count ?? 0),
          avgRpm: Number(s.avg_rpm ?? 0),
          laneBalance: Number(s.lane_balance ?? 0),
        }),
      );
    } catch (err) {
      console.error("[api] getStateGrades failed, returning []:", err);
      return [];
    }
  },

  // GET /api/fleet/notifications → AppNotification[]
  async getNotifications(): Promise<AppNotification[]> {
    try {
      const data = await j<any>("/api/fleet/notifications");
      const rows: any[] = data?.notifications ?? [];
      // Empty backend (no notifications yet) → mock data so the demo isn't blank.
      if (!rows.length) return mockApi.getNotifications();
      return rows.map(
        (n): AppNotification => ({
          id: String(n.id ?? ""),
          title: n.type ?? "Notification",
          body: n.message ?? "",
          severity: "info",
          category: "system",
          at: n.sent_at ? new Date(n.sent_at).getTime() : Date.now(),
          read: n.status === "read",
        }),
      );
    } catch (err) {
      console.error("[api] getNotifications failed, using mock:", err);
      return mockApi.getNotifications();
    }
  },

  // ── Remaining methods: not yet backed by dedicated endpoints → mock. ──
  getLaneMarkets: () => mockApi.getLaneMarkets(),
  getMarketRateTrend: () => mockApi.getMarketRateTrend(),
  getRevenueBreakdown: () => mockApi.getRevenueBreakdown(),
  getRevenueChannels: () => mockApi.getRevenueChannels(),
  getRevenuePeriod: (period) => mockApi.getRevenuePeriod(period),
  getDriverRevenue: (period) => mockApi.getDriverRevenue(period),
  getCostBreakdown: () => mockApi.getCostBreakdown(),
  getLoadHistory: () => mockApi.getLoadHistory(),
  getAtriCosts: () => mockApi.getAtriCosts(),
  getDriverMessages: () => mockApi.getDriverMessages(),
  getSettings: () => mockApi.getSettings(),
  saveSettings: (section, value) => mockApi.saveSettings(section, value),
};
