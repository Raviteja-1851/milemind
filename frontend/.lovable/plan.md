## MileMind on TanStack Start — Core Build

Dark fleet management dashboard with mock data now, easy switch to FastAPI later. Core scope first: Dashboard, Drivers, Find Load. Markets/Revenue/Notifications come in a follow-up.

### Design tokens (src/styles.css)
Replace shadcn defaults with the MileMind dark palette (bg #050A14, surface #0B1220, card #111827, border #1F2937, primary #3B82F6, success #10B981, warning #F59E0B, danger #EF4444, text #F8FAFC / #94A3B8 / #64748B). Use hex→oklch for the CSS variables so all shadcn components inherit. Force `.dark` on `<html>` in `__root.tsx`. Inter font via `<link>` in root head.

### Routes (file-based)
```
src/routes/
  __root.tsx              app shell: sidebar + topbar + <Outlet/>
  index.tsx               redirect → /dashboard
  dashboard.tsx           KPI cards, revenue chart, active loads, fleet status
  drivers.tsx             driver table + status filters + assign drawer
  drivers.$id.tsx         driver detail (basic)
  find-load.tsx           load search form + ranked results + agent pipeline
```
Sidebar links for Markets/Revenue/Notifications render as "Coming soon" stubs so nav is complete.

### App shell
- `src/components/layout/Sidebar.tsx` — collapsible, lucide icons, active state, mobile sheet via shadcn `Sheet`.
- `src/components/layout/Topbar.tsx` — search, notifications bell, user menu.
- `src/components/layout/AppShell.tsx` — used in `__root.tsx` around `<Outlet/>` (skipped for `/` redirect).

### Data layer (mock now, FastAPI later)
```
src/lib/api/
  client.ts        chooses mock vs http via import.meta.env.VITE_API_MODE
  types.ts         Driver, Load, KpiSnapshot, AgentEvent, etc.
  mock/
    drivers.ts, loads.ts, kpis.ts, sse.ts (simulated EventSource)
  http/
    drivers.ts, loads.ts, kpis.ts, sse.ts (fetch + EventSource against VITE_API_BASE_URL)
  index.ts         export const api = mode === 'http' ? httpApi : mockApi
```
All pages import `{ api } from '@/lib/api'`. Switch backends by setting `VITE_API_MODE=http` and `VITE_API_BASE_URL=...`. TanStack Query wraps every read (loader `ensureQueryData` + component `useSuspenseQuery`).

### Feature components
- `dashboard/KpiCard.tsx`, `RevenueChart.tsx` (recharts area, blue→transparent), `ActiveLoadsTable.tsx`, `FleetStatusDonut.tsx`.
- `drivers/DriverTable.tsx`, `DriverStatusBadge.tsx`, `AssignLoadDrawer.tsx`.
- `find-load/LoadSearchForm.tsx`, `LoadResultCard.tsx` (profit score, RPM, deadhead), `AgentPipeline.tsx` (live SSE stream of agent steps with status pills).

### Charts
Recharts with transparent bg, `stroke="white/5"` grid, `#64748B` axis text, tooltip styled as `bg-card border-border`. Color map: blue revenue, green profit, red costs, yellow driver pay.

### Quality bar
- TS strict (already on).
- Mobile-responsive sidebar (Sheet < md).
- Semantic HTML, single H1 per route, head() meta per route.
- No hardcoded color utilities — all via tokens.

### Out of scope (this pass)
Markets page, Revenue analytics page, Notifications center, auth, real backend wiring. Stubs only.

### Follow-up
Once core lands, add the remaining 3 pages + Lovable Cloud auth if you want gated access.
