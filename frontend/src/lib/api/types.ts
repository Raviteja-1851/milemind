export type DriverStatus = "available" | "driving" | "resting" | "off_duty";

export interface Driver {
  id: string;
  name: string;
  initials: string;
  status: DriverStatus;
  truck: string;
  location: string;
  hoursRemaining: number;
  weeklyMiles: number;
  weeklyRevenue: number;
  rating: number;
  equipment?: string;
  assignedLoadId?: string;
}

export interface CostBreakdown {
  fuel: number;
  driverPay: number;
  maintenance: number;
  insurance: number;
  tolls: number;
  returnPenalty: number;
}

export interface Load {
  id: string;
  origin: string;
  destination: string;
  pickupAt: string;
  deliverBy: string;
  miles: number;
  deadheadMiles: number;
  rate: number;
  rpm: number;
  profit: number;
  profitScore: number;
  /** Destination market_health 0–100 from the market agent. */
  marketScore?: number;
  marketGrade?: MarketGrade;
  equipment: "Dry Van" | "Reefer" | "Flatbed";
  weight: number;
  broker: string;
  brokerRating: number;
  /** Real per-load ATRI costs from the backend (undefined → card estimates). */
  costBreakdown?: CostBreakdown;
}

export interface KpiSnapshot {
  revenueWeek: number;
  revenueWeekDelta: number;
  loadsActive: number;
  loadsActiveDelta: number;
  driversOnDuty: number;
  driversTotal: number;
  avgRpm: number;
  avgRpmDelta: number;
}

export interface RevenuePoint {
  day: string;
  revenue: number;
  profit: number;
  costs: number;
  driverPay: number;
}

export interface FleetStatusSlice {
  status: DriverStatus;
  count: number;
}

export type AgentStepStatus = "pending" | "running" | "done" | "error";

export interface AgentEvent {
  id: string;
  step: string;
  label: string;
  status: AgentStepStatus;
  detail?: string;
  at: number;
}

export interface LoadSearchInput {
  origin: string;
  destination?: string;
  radius: number;
  equipment?: Load["equipment"];
  minRpm?: number;
  /* optional driver context forwarded to the real backend /api/run */
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  hoursRemaining?: number;
  location?: string;
  requirements?: string[];
}

export interface LaneMarket {
  id: string;
  origin: string;
  destination: string;
  avgRate: number;
  rpm: number;
  loadsPosted: number;
  trucksAvailable: number;
  demandScore: number;
  trend: number;
}

export interface MarketRatePoint {
  week: string;
  dryVan: number;
  reefer: number;
  flatbed: number;
}

export interface RevenueBreakdownRow {
  driverId: string;
  driverName: string;
  initials: string;
  loads: number;
  miles: number;
  revenue: number;
  costs: number;
  driverPay: number;
  profit: number;
  margin: number;
}

export interface RevenueChannelSlice {
  channel: string;
  amount: number;
}

/* ─────────── Markets page ─────────── */

export type MarketGrade = "A" | "B" | "C" | "D";

/** Letter grade from market_health (matches backend market_score._market_grade). */
export function gradeFromMarketScore(score: number): MarketGrade {
  if (score >= 80) return "A";
  if (score >= 60) return "B";
  if (score >= 40) return "C";
  return "D";
}

export interface UsMarket {
  rank: number;
  city: string;
  state: string;           // 2-letter abbr
  stateName: string;
  outboundLoads: number;
  avgRpm: number;
  laneBalance: number;     // outbound / inbound ratio
  grade: MarketGrade;
}

export interface UsStateGrade {
  state: string;
  city: string;
  grade: MarketGrade;
  marketScore: number;
  outboundLoads: number;
  avgRpm: number;
  laneBalance: number;
}

/* ─────────── Revenue page ─────────── */

export type RevenuePeriod = "today" | "week" | "month" | "ytd";

export interface RevenuePeriodKpis {
  totalRevenue: number;
  netProfit: number;
  loadsCompleted: number;
  avgPerLoad: number;
  revenueDelta: number;
  profitDelta: number;
  loadsDelta: number;
  avgDelta: number;
}

export interface DriverRevenueBar {
  driver: string;
  revenue: number;
}

export interface CostSlice {
  category: string;
  amount: number;
  color: string;
}

export interface LoadHistoryRow {
  id: string;
  date: string;
  driver: string;
  lane: string;
  miles: number;
  revenue: number;
  profit: number;
  status: "Delivered" | "In Transit" | "Cancelled";
}

export interface AtriCostRow {
  category: string;
  perMile: number;
  share: number;
}

/* ─────────── Notifications page ─────────── */

export type MessageType = "assignment" | "reminder" | "confirmation" | "update";
export type MessageStatus = "sent" | "delivered" | "read" | "failed";

export interface DriverMessage {
  id: string;
  driverName: string;
  driverInitials: string;
  loadId: string;
  message: string;
  at: number;
  type: MessageType;
  status: MessageStatus;
}

/* ─────────── Settings page ─────────── */

export interface SettingsBundle {
  company: {
    name: string;
    mcNumber: string;
    dotNumber: string;
    email: string;
    phone: string;
    address: string;
  };
  fleet: {
    defaultEquipment: Load["equipment"];
    hosCycle: "70/8" | "60/7";
    maxDrivingHours: number;
    minRpm: number;
  };
  notifications: {
    smsEnabled: boolean;
    emailEnabled: boolean;
    pushEnabled: boolean;
    hosAlerts: boolean;
    rateAlerts: boolean;
  };
  api: {
    baseUrl: string;
    apiKey: string;
    mode: "mock" | "http";
  };
}

/* ─────────── Notifications (legacy) ─────────── */

export type NotificationSeverity = "info" | "success" | "warning" | "danger";
export type NotificationCategory = "load" | "driver" | "broker" | "system" | "compliance";

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  severity: NotificationSeverity;
  category: NotificationCategory;
  at: number;
  read: boolean;
  actionLabel?: string;
}

export interface ApiClient {
  getKpis(): Promise<KpiSnapshot>;
  getRevenueSeries(): Promise<RevenuePoint[]>;
  getFleetStatus(): Promise<FleetStatusSlice[]>;
  getDrivers(): Promise<Driver[]>;
  getDriver(id: string): Promise<Driver | undefined>;
  getActiveLoads(): Promise<Load[]>;
  searchLoads(input: LoadSearchInput): Promise<Load[]>;
  streamAgentEvents(input: LoadSearchInput, onEvent: (e: AgentEvent) => void): () => void;
  assignLoad(driverId: string, loadId: string): Promise<void>;
  getLaneMarkets(): Promise<LaneMarket[]>;
  getMarketRateTrend(): Promise<MarketRatePoint[]>;
  getRevenueBreakdown(): Promise<RevenueBreakdownRow[]>;
  getRevenueChannels(): Promise<RevenueChannelSlice[]>;
  getNotifications(): Promise<AppNotification[]>;
  /* new */
  getUsMarkets(): Promise<UsMarket[]>;
  getStateGrades(): Promise<UsStateGrade[]>;
  getRevenuePeriod(period: RevenuePeriod): Promise<RevenuePeriodKpis>;
  getDriverRevenue(period: RevenuePeriod): Promise<DriverRevenueBar[]>;
  getCostBreakdown(): Promise<CostSlice[]>;
  getLoadHistory(): Promise<LoadHistoryRow[]>;
  getAtriCosts(): Promise<AtriCostRow[]>;
  getDriverMessages(): Promise<DriverMessage[]>;
  getSettings(): Promise<SettingsBundle>;
  saveSettings(section: keyof SettingsBundle, value: SettingsBundle[keyof SettingsBundle]): Promise<void>;
}
