import type { AgentEvent, ApiClient, LoadSearchInput, SettingsBundle } from "../types";
import {
  buildDriverRevenue,
  buildFleetStatus,
  buildKpis,
  buildRevenueBreakdown,
  buildRevenuePeriod,
  buildRevenueSeries,
  mockActiveLoads,
  mockAtriCosts,
  mockCostBreakdown,
  mockDriverMessages,
  mockDrivers,
  mockLaneMarkets,
  mockLoadHistory,
  mockMarketTrend,
  mockNotifications,
  mockRevenueChannels,
  mockSettings,
  mockUsMarkets,
  mockStateGrades,
  searchCandidateLoads,
} from "./data";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

let settingsStore: SettingsBundle = structuredClone(mockSettings);

export const mockApi: ApiClient = {
  async getKpis() { await delay(120); return buildKpis(); },
  async getRevenueSeries() { await delay(120); return buildRevenueSeries(); },
  async getFleetStatus() { await delay(100); return buildFleetStatus(); },
  async getDrivers() { await delay(120); return mockDrivers; },
  async getDriver(id) { await delay(100); return mockDrivers.find((d) => d.id === id); },
  async getActiveLoads() { await delay(120); return mockActiveLoads; },
  async searchLoads(_input: LoadSearchInput) { await delay(350); return searchCandidateLoads(); },
  streamAgentEvents(_input, onEvent) {
    const steps: Array<Omit<AgentEvent, "id" | "at" | "status">> = [
      { step: "ingest", label: "Ingesting available loads", detail: "Polling DAT, Truckstop, broker APIs" },
      { step: "filter", label: "Filtering by equipment & HOS", detail: "Matching driver constraints" },
      { step: "score", label: "Scoring profitability", detail: "Modeling fuel, tolls, deadhead, lane bias" },
      { step: "rank", label: "Ranking candidates", detail: "Top 6 selected by margin" },
      { step: "verify", label: "Verifying broker credit", detail: "Cross-checking payment history" },
    ];
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    steps.forEach((s, idx) => {
      timers.push(setTimeout(() => { if (!cancelled) onEvent({ ...s, id: `${s.step}-start`, status: "running", at: Date.now() }); }, idx * 700));
      timers.push(setTimeout(() => { if (!cancelled) onEvent({ ...s, id: `${s.step}-done`, status: "done", at: Date.now() }); }, idx * 700 + 600));
    });
    return () => { cancelled = true; timers.forEach(clearTimeout); };
  },
  async assignLoad() { await delay(250); },
  async getLaneMarkets() { await delay(100); return mockLaneMarkets; },
  async getMarketRateTrend() { await delay(100); return mockMarketTrend; },
  async getRevenueBreakdown() { await delay(120); return buildRevenueBreakdown(); },
  async getRevenueChannels() { await delay(120); return mockRevenueChannels; },
  async getNotifications() { await delay(120); return mockNotifications; },
  async getUsMarkets() { await delay(120); return mockUsMarkets; },
  async getStateGrades() { await delay(120); return mockStateGrades; },
  async getRevenuePeriod(period) { await delay(100); return buildRevenuePeriod(period); },
  async getDriverRevenue(period) { await delay(100); return buildDriverRevenue(period); },
  async getCostBreakdown() { await delay(100); return mockCostBreakdown; },
  async getLoadHistory() { await delay(120); return mockLoadHistory; },
  async getAtriCosts() { await delay(100); return mockAtriCosts; },
  async getDriverMessages() { await delay(120); return mockDriverMessages; },
  async getSettings() { await delay(80); return settingsStore; },
  async saveSettings(section, value) {
    await delay(200);
    settingsStore = { ...settingsStore, [section]: value };
  },
};
