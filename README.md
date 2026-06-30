# MileMind

AI-powered fleet load optimizer for trucking companies.  
Built for **Buildathon Dallas 2026 — Statement 6**.

MileMind helps small fleet dispatchers answer one question: *which load actually makes the most money after every cost?* Instead of chasing gross rate, a four-agent LangGraph pipeline ranks loads by **true net profit** — including deadhead, ATRI operating costs, and the penalty for dropping a truck in a weak freight market.

---

## The Problem

Over **95%** of US trucking companies run fewer than 10 trucks on **3–6% margins**. The biggest controllable cost is the **empty mile** — **15–20%** of all truck miles earn nothing. Drivers and dispatchers often pick loads by gross rate, missing the real metric: **net profit after all costs**, including deadhead miles in both directions and the cost of returning from a dead market.

A $1,550 load that drops the driver in Greenville, SC can look great on paper and still lose money once fuel, driver pay, maintenance, insurance, tolls, and return deadhead are applied.

---

## What MileMind Does

1. A fleet dispatcher **selects a driver** (location, equipment, HOS).
2. A **4-agent LangGraph pipeline** finds the most profitable load available right now — not the highest-paying one.
3. Costs modeled with **ATRI 2025** constants: fuel, driver pay, maintenance, insurance, tolls, plus a **return deadhead penalty** scaled by destination market health.
4. The dispatcher **reviews ranked results** (net profit + market score) and assigns with one click.
5. The **Notification agent** records the assignment, updates driver stats, and schedules pickup/delivery reminders (SMS simulated in demo).

---

## Live Demo

[▶ Watch MileMind Demo on YouTube](https://youtu.be/8Zvi168cHDA)

Repository: [github.com/Raviteja-1851/milemind](https://github.com/Raviteja-1851/milemind)

---

## Architecture

```
Dispatcher UI (TanStack Start)
        │
        ▼ POST /api/run  ──►  SSE /api/stream/{thread_id}
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│  LangGraph StateGraph  (MemorySaver checkpointer)       │
│                                                         │
│  Discovery ──► Calculator ──► Market ──► human_gate     │
│  (Qwen3-8B)    (Qwen3-8B)     (Qwen3-30B)   (pause)     │
│                                              │          │
│                                              ▼          │
│                                    Notification         │
│                                    (Qwen3-8B)           │
└─────────────────────────────────────────────────────────┘
        │
        ▼
   Supabase PostgreSQL  (loads, drivers, assigned_loads)
   Tavily MCP            (live diesel price, market sentiment)
```

### Discovery Agent — Qwen3-8B (Featherless)

Finds loads near the driver within HOS limits. Filters by equipment type and endorsements. Uses Supabase MCP tools to query ~104k synthetic freight loads geospatially.

### Cost Calculator Agent — Qwen3-8B (Featherless)

Fetches **live US diesel price** via Tavily (single LLM tool call). Calculates **true net profit** for every candidate load using ATRI 2025 cost constants in **pure Python** — no LLM arithmetic. This hybrid cut calculator latency from ~3 minutes to ~10 seconds.

### Market Intel Agent — Qwen3-30B-A3B (Featherless)

Scores destination markets on outbound demand, lane balance, and rate levels. Applies **return deadhead penalty**. Ranks loads by combined profit + market health. Surfaces **top 10 US markets** and **state-level grade map** (A–D).

### Notification Agent — Qwen3-8B (Featherless)

Runs after the dispatcher selects a load (graph resume). Records assignment in Supabase, updates driver YTD miles/revenue, schedules APScheduler reminders, simulates driver SMS.

### Orchestration

**LangGraph `StateGraph`** with a shared **`MemorySaver`** checkpointer:

- Each `POST /api/run` builds its **own streaming graph instance**; agent progress flows to the client via **`asyncio.Queue` → SSE**.
- A **module-level graph** shares the same checkpointer to **resume** the paused pipeline after `POST /api/loads/select/{load_id}` — human-in-the-loop without Deep Agents, pure LangGraph.

---

## Key Technical Decisions

**LLM-as-worker, not LLM-as-decorator**  
Every agent must call its tools directly; orchestration code extracts results from `ToolMessage` payloads. If an agent skips a required tool call, the pipeline **fails loudly** instead of silently falling back to deterministic code.

**Hybrid execution where it matters**  
The Calculator agent uses the LLM only for one Tavily diesel-price search. All per-load cost math is deterministic Python — auditable, fast, and testable.

**All cost constants cited from ATRI 2025**  
No made-up numbers. Fuel at 6.5 MPG, driver wages $0.779/mi, benefits $0.197/mi, maintenance $0.198/mi, insurance $0.099/mi — every constant traceable to source (see table below).

**Return deadhead penalty — derived, not guessed**  
100,000 avg annual miles × 16.7% empty (ATRI 2025) ÷ ~111 avg loads/year ≈ **150 empty miles per load cycle**, scaled by destination `market_health` (0–100).

**Human-in-the-loop via LangGraph interrupt**  
The graph pauses at `human_gate` after ranking. SSE emits `loads_ready` then `complete` but **stays open** until notification finishes. The dispatcher selects a load via a separate endpoint; the same checkpointed `thread_id` resumes into the Notification agent.

**Two-model routing**  
Fast agents (Discovery, Calculator, Notification) → **Qwen3-8B**. Heavy reasoning (Market Intel tool chain + Tavily) → **Qwen3-30B-A3B**. Routed through Featherless OpenAI-compatible API.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | FastAPI, LangGraph, LangChain, Featherless AI (Qwen3-8B / Qwen3-30B-A3B), Tavily MCP, Supabase PostgreSQL, APScheduler, geopy |
| **Frontend** | TanStack Start, TypeScript, Tailwind CSS, shadcn/ui, Recharts, Server-Sent Events |
| **Data** | 104,000 synthetic freight loads (3 formats), parsed and verified against broker PDF rate sheets |

---

## Cost Model (ATRI 2025 Cited)

**Source:** ATRI *An Analysis of the Operational Costs of Trucking* — [truckingresearch.org/2025/07/](https://truckingresearch.org/2025/07/)

| Constant | Value | Source |
|---|---|---|
| Fuel economy | 6.5 MPG | ATRI 2025 industry avg |
| Driver wages | $0.779/mi | ATRI 2024 |
| Driver benefits | $0.197/mi | ATRI 2024 |
| Maintenance | $0.198/mi | ATRI 2024 |
| Insurance | $0.099/mi | ATRI 2024 |
| Tolls | $0.05/mi | ATRI 2024 estimate |
| Empty miles avg | 16.7% | ATRI 2024 |

**Return deadhead penalty formula:**

```
penalty = ((100 - market_health) / 100) × 150 mi × (diesel_price / 6.5 MPG)
```

**True net profit:**

```
net = gross_rate - deadhead_fuel - loaded_fuel - driver_pay - maintenance
      - insurance - tolls - return_deadhead_penalty
```

---

## Setup Instructions

### Prerequisites

- Python 3.11+
- Node.js 20+
- Supabase project with `loads`, `drivers`, and `assigned_loads` tables
- API keys: Featherless, Tavily, Supabase

### Backend

```bash
cd backend
python -m venv .venv

# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

Create `backend/.env`:

```env
FEATHERLESS_API_KEY=your_featherless_key
TAVILY_API_KEY=your_tavily_key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your_supabase_service_role_key
```

Start the API:

```bash
# from repo root
python -m uvicorn backend.main:app --reload --port 8000
```

On startup, the server seeds demo drivers (if empty) and pre-computes **top 10 markets** + **state grades** from the loads table.

### Frontend

```bash
cd frontend
npm install
```

Create `frontend/.env.local`:

```env
VITE_API_URL=http://localhost:8000
```

Start the dev server:

```bash
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:8080` or `:8081`).

### Load data (optional)

Synthetic load CSV/PDF sources live under `backend/data/raw/`. Use `backend/data/parser.py` to ingest into Supabase when setting up a fresh database.

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/run` | Start agent pipeline; returns `{ thread_id }` |
| `GET` | `/api/stream/{thread_id}` | SSE stream of agent logs, `loads_ready`, `complete`, `notified` |
| `GET` | `/api/loads/ranked/{thread_id}` | Ranked loads from checkpoint state |
| `POST` | `/api/loads/select/{load_id}` | Resume graph after dispatcher selection |
| `GET` | `/api/markets/top10` | Top 10 freight markets (cached on startup) |
| `GET` | `/api/markets/state-grades` | A–D grade for all US map states |
| `GET` | `/api/fleet/dashboard` | Fleet KPIs, active loads, notifications |
| `GET` | `/api/fleet/drivers` | All drivers |
| `GET` | `/api/fleet/drivers/{id}` | Driver detail + load history |
| `POST` | `/api/fleet/drivers` | Create driver |
| `PATCH` | `/api/fleet/drivers/{id}` | Update driver status/location |
| `GET` | `/api/fleet/loads/active` | Assigned loads (joined with load + driver data) |
| `GET` | `/api/fleet/loads/history` | Completed/cancelled assignments |
| `GET` | `/api/fleet/revenue` | Revenue aggregates by period |
| `GET` | `/api/fleet/notifications` | Recent notification log |

### Example: run pipeline

```bash
curl -X POST http://localhost:8000/api/run \
  -H "Content-Type: application/json" \
  -d '{
    "driver_id": "<uuid>",
    "driver_name": "James Wilson",
    "driver_phone": "+19015550001",
    "driver_location": "Memphis, TN",
    "equipment_type": "Dry Van",
    "hours_remaining": 11,
    "requirements": [],
    "company_id": "default"
  }'
```

Then open `GET /api/stream/{thread_id}` in the browser or EventSource client to watch agents run.

---

## What I'd Build Next

- **Real SMS delivery** — Twilio / Infobip production tier (demo simulates SMS to console)
- **Multi-company tenancy** — row-level isolation per fleet operator
- **Live load board APIs** — DAT, Truckstop, broker EDI integrations
- **Driver mobile app** — delivery confirmation, document upload, HOS sync
- **Route optimization** — multi-stop sequencing on top of profit-ranked loads

---

## Author

**Raviteja Bejawada**  
AI/ML Engineer — Memphis, TN  

GitHub: [Raviteja-1851](https://github.com/Raviteja-1851)

---

*Built with LangGraph, ATRI 2025 cost data, and the belief that small fleets deserve the same dispatch intelligence as the big carriers.*
