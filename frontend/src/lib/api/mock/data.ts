import type {
  AppNotification,
  AtriCostRow,
  CostSlice,
  Driver,
  DriverMessage,
  DriverRevenueBar,
  FleetStatusSlice,
  KpiSnapshot,
  LaneMarket,
  Load,
  LoadHistoryRow,
  MarketRatePoint,
  RevenueBreakdownRow,
  RevenueChannelSlice,
  RevenuePeriod,
  RevenuePeriodKpis,
  RevenuePoint,
  SettingsBundle,
  UsMarket,
  UsStateGrade,
  MarketGrade,
} from "../types";

export const mockDrivers: Driver[] = [
  { id: "d1", name: "Marcus Reed", initials: "MR", status: "driving", truck: "T-104", location: "I-80 W · Iowa", hoursRemaining: 6.5, weeklyMiles: 2840, weeklyRevenue: 7120, rating: 4.9, assignedLoadId: "l1" },
  { id: "d2", name: "Jasmine Carter", initials: "JC", status: "available", truck: "T-118", location: "Chicago, IL", hoursRemaining: 11, weeklyMiles: 2210, weeklyRevenue: 5980, rating: 4.8 },
  { id: "d3", name: "Diego Alvarez", initials: "DA", status: "driving", truck: "T-122", location: "I-40 E · Tennessee", hoursRemaining: 3.2, weeklyMiles: 3120, weeklyRevenue: 8430, rating: 4.7, assignedLoadId: "l2" },
  { id: "d4", name: "Priya Singh", initials: "PS", status: "resting", truck: "T-131", location: "Amarillo, TX", hoursRemaining: 0, weeklyMiles: 2680, weeklyRevenue: 6940, rating: 4.9 },
  { id: "d5", name: "Tomás Becker", initials: "TB", status: "available", truck: "T-145", location: "Denver, CO", hoursRemaining: 10, weeklyMiles: 1950, weeklyRevenue: 5210, rating: 4.6 },
  { id: "d6", name: "Aisha Mensah", initials: "AM", status: "off_duty", truck: "T-150", location: "Atlanta, GA", hoursRemaining: 0, weeklyMiles: 0, weeklyRevenue: 0, rating: 4.8 },
  { id: "d7", name: "Logan Pierce", initials: "LP", status: "driving", truck: "T-161", location: "I-10 W · Arizona", hoursRemaining: 8, weeklyMiles: 2990, weeklyRevenue: 7610, rating: 4.7, assignedLoadId: "l3" },
  { id: "d8", name: "Wei Zhang", initials: "WZ", status: "available", truck: "T-172", location: "Portland, OR", hoursRemaining: 11, weeklyMiles: 2100, weeklyRevenue: 5640, rating: 4.9 },
];

export const mockActiveLoads: Load[] = [
  { id: "l1", origin: "Omaha, NE", destination: "Salt Lake City, UT", pickupAt: "2026-06-28T14:00:00Z", deliverBy: "2026-06-30T18:00:00Z", miles: 968, deadheadMiles: 42, rate: 2710, rpm: 2.8, profit: 1140, profitScore: 84, equipment: "Dry Van", weight: 38000, broker: "Coyote Logistics", brokerRating: 4.6 },
  { id: "l2", origin: "Nashville, TN", destination: "Raleigh, NC", pickupAt: "2026-06-28T10:00:00Z", deliverBy: "2026-06-29T16:00:00Z", miles: 540, deadheadMiles: 18, rate: 1620, rpm: 3.0, profit: 720, profitScore: 78, equipment: "Reefer", weight: 41000, broker: "C.H. Robinson", brokerRating: 4.5 },
  { id: "l3", origin: "Phoenix, AZ", destination: "Los Angeles, CA", pickupAt: "2026-06-28T09:00:00Z", deliverBy: "2026-06-28T22:00:00Z", miles: 372, deadheadMiles: 12, rate: 1190, rpm: 3.2, profit: 540, profitScore: 81, equipment: "Dry Van", weight: 32000, broker: "TQL", brokerRating: 4.4 },
];

const candidateLoads: Load[] = [
  { id: "c1", origin: "Chicago, IL", destination: "Dallas, TX", pickupAt: "2026-06-29T08:00:00Z", deliverBy: "2026-06-30T20:00:00Z", miles: 925, deadheadMiles: 22, rate: 3050, rpm: 3.3, profit: 1380, profitScore: 92, equipment: "Dry Van", weight: 39000, broker: "Coyote Logistics", brokerRating: 4.7 },
  { id: "c2", origin: "Chicago, IL", destination: "Atlanta, GA", pickupAt: "2026-06-29T10:00:00Z", deliverBy: "2026-07-01T12:00:00Z", miles: 715, deadheadMiles: 35, rate: 2180, rpm: 3.05, profit: 980, profitScore: 86, equipment: "Reefer", weight: 42000, broker: "C.H. Robinson", brokerRating: 4.5 },
  { id: "c3", origin: "Chicago, IL", destination: "Denver, CO", pickupAt: "2026-06-29T14:00:00Z", deliverBy: "2026-07-01T18:00:00Z", miles: 1003, deadheadMiles: 48, rate: 2810, rpm: 2.8, profit: 1090, profitScore: 79, equipment: "Dry Van", weight: 36000, broker: "TQL", brokerRating: 4.3 },
  { id: "c4", origin: "Chicago, IL", destination: "Nashville, TN", pickupAt: "2026-06-29T07:00:00Z", deliverBy: "2026-06-30T15:00:00Z", miles: 470, deadheadMiles: 18, rate: 1480, rpm: 3.15, profit: 690, profitScore: 83, equipment: "Flatbed", weight: 44000, broker: "Echo Global", brokerRating: 4.4 },
  { id: "c5", origin: "Chicago, IL", destination: "Minneapolis, MN", pickupAt: "2026-06-29T09:00:00Z", deliverBy: "2026-06-30T11:00:00Z", miles: 410, deadheadMiles: 12, rate: 1190, rpm: 2.9, profit: 520, profitScore: 74, equipment: "Dry Van", weight: 33000, broker: "Coyote Logistics", brokerRating: 4.6 },
  { id: "c6", origin: "Chicago, IL", destination: "Kansas City, MO", pickupAt: "2026-06-29T11:00:00Z", deliverBy: "2026-06-30T16:00:00Z", miles: 510, deadheadMiles: 28, rate: 1380, rpm: 2.7, profit: 460, profitScore: 68, equipment: "Reefer", weight: 38000, broker: "TQL", brokerRating: 4.2 },
];

export function buildKpis(): KpiSnapshot {
  return { revenueWeek: 142890, revenueWeekDelta: 12.4, loadsActive: 18, loadsActiveDelta: 3, driversOnDuty: 6, driversTotal: 8, avgRpm: 2.94, avgRpmDelta: 4.1 };
}

export function buildRevenueSeries(): RevenuePoint[] {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return days.map((day, i) => {
    const revenue = 18000 + Math.round(Math.sin(i * 0.9) * 3500) + i * 900;
    const costs = Math.round(revenue * 0.32);
    const driverPay = Math.round(revenue * 0.28);
    const profit = revenue - costs - driverPay;
    return { day, revenue, profit, costs, driverPay };
  });
}

export function buildFleetStatus(): FleetStatusSlice[] {
  const counts = mockDrivers.reduce<Record<string, number>>((acc, d) => {
    acc[d.status] = (acc[d.status] ?? 0) + 1;
    return acc;
  }, {});
  return (["driving", "available", "resting", "off_duty"] as const).map((status) => ({ status, count: counts[status] ?? 0 }));
}

export function searchCandidateLoads(): Load[] {
  return [...candidateLoads].sort((a, b) => b.profitScore - a.profitScore);
}

export const mockLaneMarkets: LaneMarket[] = [
  { id: "ln1", origin: "Chicago, IL", destination: "Dallas, TX", avgRate: 3050, rpm: 3.3, loadsPosted: 412, trucksAvailable: 178, demandScore: 92, trend: 6.4 },
  { id: "ln2", origin: "Los Angeles, CA", destination: "Phoenix, AZ", avgRate: 1190, rpm: 3.2, loadsPosted: 388, trucksAvailable: 220, demandScore: 86, trend: 3.8 },
];

export const mockMarketTrend: MarketRatePoint[] = [
  { week: "W-7", dryVan: 2.42, reefer: 2.78, flatbed: 2.91 },
  { week: "Now", dryVan: 2.94, reefer: 3.12, flatbed: 3.21 },
];

export function buildRevenueBreakdown(): RevenueBreakdownRow[] {
  return mockDrivers
    .filter((d) => d.weeklyRevenue > 0)
    .map((d) => {
      const costs = Math.round(d.weeklyRevenue * 0.32);
      const driverPay = Math.round(d.weeklyRevenue * 0.28);
      const profit = d.weeklyRevenue - costs - driverPay;
      return { driverId: d.id, driverName: d.name, initials: d.initials, loads: Math.max(1, Math.round(d.weeklyMiles / 700)), miles: d.weeklyMiles, revenue: d.weeklyRevenue, costs, driverPay, profit, margin: +(profit / d.weeklyRevenue * 100).toFixed(1) };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export const mockRevenueChannels: RevenueChannelSlice[] = [
  { channel: "Coyote Logistics", amount: 48200 },
  { channel: "C.H. Robinson", amount: 36400 },
  { channel: "TQL", amount: 28100 },
  { channel: "Echo Global", amount: 18900 },
  { channel: "Direct shippers", amount: 11290 },
];

export const mockNotifications: AppNotification[] = [];

/* ─────────── Markets ─────────── */

export const mockUsMarkets: UsMarket[] = [
  { rank: 1,  city: "Chicago",      state: "IL", stateName: "Illinois",      outboundLoads: 4120, avgRpm: 3.30, laneBalance: 1.92, grade: "A" },
  { rank: 2,  city: "Atlanta",      state: "GA", stateName: "Georgia",       outboundLoads: 3880, avgRpm: 3.18, laneBalance: 1.84, grade: "A" },
  { rank: 3,  city: "Dallas",       state: "TX", stateName: "Texas",         outboundLoads: 3620, avgRpm: 3.05, laneBalance: 1.71, grade: "A" },
  { rank: 4,  city: "Los Angeles",  state: "CA", stateName: "California",    outboundLoads: 3410, avgRpm: 2.98, laneBalance: 1.42, grade: "B" },
  { rank: 5,  city: "Memphis",      state: "TN", stateName: "Tennessee",     outboundLoads: 2980, avgRpm: 2.94, laneBalance: 1.55, grade: "B" },
  { rank: 6,  city: "Indianapolis", state: "IN", stateName: "Indiana",       outboundLoads: 2710, avgRpm: 2.88, laneBalance: 1.38, grade: "B" },
  { rank: 7,  city: "Harrisburg",   state: "PA", stateName: "Pennsylvania",  outboundLoads: 2440, avgRpm: 2.74, laneBalance: 1.12, grade: "C" },
  { rank: 8,  city: "Phoenix",      state: "AZ", stateName: "Arizona",       outboundLoads: 2210, avgRpm: 2.62, laneBalance: 0.95, grade: "C" },
  { rank: 9,  city: "Denver",       state: "CO", stateName: "Colorado",      outboundLoads: 1980, avgRpm: 2.55, laneBalance: 0.88, grade: "C" },
  { rank: 10, city: "Seattle",      state: "WA", stateName: "Washington",    outboundLoads: 1740, avgRpm: 2.41, laneBalance: 0.72, grade: "D" },
];

const MAP_STATE_ABBRS = [
  "AK", "AL", "AR", "AZ", "CA", "CO", "DC", "DE", "FL", "GA", "HI", "IA", "ID",
  "IL", "IN", "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "MS", "MT",
  "NC", "ND", "NE", "NH", "NJ", "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI",
  "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WA", "WI", "WV", "WY",
] as const;

const MOCK_STATE_GRADES: MarketGrade[] = ["A", "B", "C", "D"];

export const mockStateGrades: UsStateGrade[] = MAP_STATE_ABBRS.map((state, index) => {
  const ranked = mockUsMarkets.find((m) => m.state === state);
  if (ranked) {
    return {
      state,
      city: ranked.city,
      grade: ranked.grade,
      marketScore: 95 - ranked.rank * 4,
      outboundLoads: ranked.outboundLoads,
      avgRpm: ranked.avgRpm,
      laneBalance: ranked.laneBalance,
    };
  }
  const grade = MOCK_STATE_GRADES[index % MOCK_STATE_GRADES.length];
  const score = grade === "A" ? 82 : grade === "B" ? 68 : grade === "C" ? 52 : 35;
  return {
    state,
    city: state,
    grade,
    marketScore: score,
    outboundLoads: 800 + (index * 37) % 1200,
    avgRpm: 2.2 + (index % 8) * 0.08,
    laneBalance: 0.6 + (index % 5) * 0.1,
  };
});

/* ─────────── Revenue ─────────── */

const periodMultipliers: Record<RevenuePeriod, number> = { today: 1, week: 7, month: 30, ytd: 178 };

export function buildRevenuePeriod(period: RevenuePeriod): RevenuePeriodKpis {
  const m = periodMultipliers[period];
  const totalRevenue = 21450 * m;
  const netProfit = Math.round(totalRevenue * 0.34);
  const loadsCompleted = Math.max(1, Math.round(2.4 * m));
  const avgPerLoad = Math.round(totalRevenue / loadsCompleted);
  const deltas: Record<RevenuePeriod, number[]> = {
    today: [4.2, 6.1, 2.0, 1.8],
    week: [12.4, 8.1, 5.3, 3.6],
    month: [9.8, 7.4, 6.9, 2.1],
    ytd: [18.6, 14.2, 11.7, 4.4],
  };
  const [revenueDelta, profitDelta, loadsDelta, avgDelta] = deltas[period];
  return { totalRevenue, netProfit, loadsCompleted, avgPerLoad, revenueDelta, profitDelta, loadsDelta, avgDelta };
}

export function buildDriverRevenue(period: RevenuePeriod): DriverRevenueBar[] {
  const m = periodMultipliers[period] / 7;
  return mockDrivers
    .filter((d) => d.weeklyRevenue > 0)
    .map((d) => ({ driver: d.name.split(" ")[0], revenue: Math.round(d.weeklyRevenue * m) }))
    .sort((a, b) => b.revenue - a.revenue);
}

export const mockCostBreakdown: CostSlice[] = [
  { category: "Fuel",          amount: 28400, color: "#EF4444" },
  { category: "Driver pay",    amount: 24100, color: "#F59E0B" },
  { category: "Maintenance",   amount: 8200,  color: "#3B82F6" },
  { category: "Insurance",     amount: 6400,  color: "#8B5CF6" },
  { category: "Tolls & permits", amount: 3100, color: "#10B981" },
  { category: "Other",         amount: 2400,  color: "#64748B" },
];

export const mockLoadHistory: LoadHistoryRow[] = [
  { id: "L-2841", date: "Jun 27", driver: "Marcus Reed",     lane: "Omaha → Salt Lake City",    miles: 968, revenue: 2710, profit: 1140, status: "Delivered" },
  { id: "L-2840", date: "Jun 27", driver: "Diego Alvarez",   lane: "Nashville → Raleigh",       miles: 540, revenue: 1620, profit: 720,  status: "In Transit" },
  { id: "L-2839", date: "Jun 26", driver: "Logan Pierce",    lane: "Phoenix → Los Angeles",     miles: 372, revenue: 1190, profit: 540,  status: "Delivered" },
  { id: "L-2838", date: "Jun 26", driver: "Jasmine Carter",  lane: "Chicago → Dallas",          miles: 925, revenue: 3050, profit: 1380, status: "Delivered" },
  { id: "L-2837", date: "Jun 25", driver: "Priya Singh",     lane: "Dallas → Amarillo",         miles: 362, revenue: 1080, profit: 470,  status: "Delivered" },
  { id: "L-2836", date: "Jun 25", driver: "Tomás Becker",    lane: "Denver → Salt Lake City",   miles: 525, revenue: 1490, profit: 610,  status: "Delivered" },
  { id: "L-2835", date: "Jun 24", driver: "Wei Zhang",       lane: "Portland → Seattle",        miles: 174, revenue: 620,  profit: 240,  status: "Cancelled" },
];

// ATRI 2025 — An Analysis of the Operational Costs of Trucking
export const mockAtriCosts: AtriCostRow[] = [
  { category: "Fuel",                       perMile: 0.659, share: 27.5 },
  { category: "Driver wages",               perMile: 0.779, share: 32.5 },
  { category: "Driver benefits",            perMile: 0.182, share: 7.6 },
  { category: "Truck/trailer payments",     perMile: 0.331, share: 13.8 },
  { category: "Repair & maintenance",       perMile: 0.207, share: 8.6 },
  { category: "Truck insurance premiums",   perMile: 0.099, share: 4.1 },
  { category: "Permits & licenses",         perMile: 0.025, share: 1.0 },
  { category: "Tires",                      perMile: 0.045, share: 1.9 },
  { category: "Tolls",                      perMile: 0.071, share: 3.0 },
];

/* ─────────── Driver messages ─────────── */

export const mockDriverMessages: DriverMessage[] = [
  { id: "m1", driverName: "Jasmine Carter", driverInitials: "JC", loadId: "L-2842", message: "New load assigned: Chicago → Dallas. Pickup tomorrow 8 AM at Door 14.", at: Date.now() - 1000 * 60 * 4, type: "assignment", status: "delivered" },
  { id: "m2", driverName: "Diego Alvarez",  driverInitials: "DA", loadId: "L-2840", message: "Reminder: HOS clock at 3.2 hrs. Begin 10-hour break by 6 PM.", at: Date.now() - 1000 * 60 * 18, type: "reminder",   status: "read" },
  { id: "m3", driverName: "Marcus Reed",    driverInitials: "MR", loadId: "L-2841", message: "Delivery confirmed at Salt Lake City DC. POD uploaded.", at: Date.now() - 1000 * 60 * 42, type: "confirmation", status: "read" },
  { id: "m4", driverName: "Logan Pierce",   driverInitials: "LP", loadId: "L-2839", message: "Lane rate update: Phoenix → LA dropped $0.18/mi this morning.", at: Date.now() - 1000 * 60 * 70, type: "update",       status: "delivered" },
  { id: "m5", driverName: "Priya Singh",    driverInitials: "PS", loadId: "L-2837", message: "Load tendered: Dallas → Amarillo, 362 mi, $1,080. Reply Y to accept.", at: Date.now() - 1000 * 60 * 95, type: "assignment", status: "sent" },
  { id: "m6", driverName: "Tomás Becker",   driverInitials: "TB", loadId: "L-2836", message: "Pre-trip inspection reminder for truck T-145.", at: Date.now() - 1000 * 60 * 60 * 2, type: "reminder", status: "read" },
  { id: "m7", driverName: "Wei Zhang",      driverInitials: "WZ", loadId: "L-2835", message: "Broker cancelled load Portland → Seattle. Deadhead reimbursement queued.", at: Date.now() - 1000 * 60 * 60 * 3, type: "update", status: "read" },
  { id: "m8", driverName: "Aisha Mensah",   driverInitials: "AM", loadId: "L-2833", message: "DOT inspection scheduled for July 5 at Atlanta yard.", at: Date.now() - 1000 * 60 * 60 * 5, type: "reminder", status: "read" },
  { id: "m9", driverName: "Marcus Reed",    driverInitials: "MR", loadId: "L-2841", message: "Pickup confirmed at Omaha DC. Bill of lading received.", at: Date.now() - 1000 * 60 * 60 * 6, type: "confirmation", status: "read" },
  { id: "m10", driverName: "Jasmine Carter", driverInitials: "JC", loadId: "L-2838", message: "Fuel discount activated at Pilot #432 (Effingham, IL).", at: Date.now() - 1000 * 60 * 60 * 8, type: "update", status: "read" },
];

/* ─────────── Settings ─────────── */

export const mockSettings: SettingsBundle = {
  company: {
    name: "Pinewood Freight LLC",
    mcNumber: "MC-845321",
    dotNumber: "DOT-3127845",
    email: "dispatch@pinewoodfreight.com",
    phone: "(312) 555-0184",
    address: "1840 W Fulton St, Chicago, IL 60612",
  },
  fleet: {
    defaultEquipment: "Dry Van",
    hosCycle: "70/8",
    maxDrivingHours: 11,
    minRpm: 2.5,
  },
  notifications: {
    smsEnabled: true,
    emailEnabled: true,
    pushEnabled: false,
    hosAlerts: true,
    rateAlerts: true,
  },
  api: {
    baseUrl: "https://api.milemind.io",
    apiKey: "mm_live_••••••••••••a31f",
    mode: "mock",
  },
};
