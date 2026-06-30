"""MileMind FastAPI — agent pipeline, SSE streaming, and fleet CRUD."""

from __future__ import annotations

import asyncio
import json
import sys
import uuid
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from geopy.extra.rate_limiter import RateLimiter
from geopy.geocoders import Nominatim
from pydantic import BaseModel, Field

from backend.agents.supervisor import build_initial_state, create_graph, graph
from backend.models.state import MileMindState
from backend.tools.market_score import _get_state_grades_sync, _get_top_10_markets_sync

load_dotenv(Path(__file__).resolve().parent / ".env")

sys.path.insert(0, str(Path(__file__).resolve().parent / "data"))
from parser import get_supabase_client

SEED_DRIVERS = [
  {
    "name": "James Wilson",
    "phone": "+19015550001",
    "equipment_type": "Dry Van",
    "status": "available",
    "hours_remaining": 11.0,
    "current_location": "Memphis, TN",
    "current_lat": 35.1495,
    "current_lon": -90.0490,
    "total_revenue_ytd": 48500,
    "total_loads_ytd": 34,
  },
  {
    "name": "Maria Santos",
    "phone": "+19015550002",
    "equipment_type": "Reefer",
    "status": "on_load",
    "hours_remaining": 6.5,
    "current_location": "Nashville, TN",
    "current_lat": 36.1627,
    "current_lon": -86.7816,
    "total_revenue_ytd": 62300,
    "total_loads_ytd": 41,
  },
  {
    "name": "David Kim",
    "phone": "+19015550003",
    "equipment_type": "Flatbed",
    "status": "available",
    "hours_remaining": 8.0,
    "current_location": "Dallas, TX",
    "current_lat": 32.7767,
    "current_lon": -96.7970,
    "total_revenue_ytd": 39200,
    "total_loads_ytd": 28,
  },
  {
    "name": "Sarah Johnson",
    "phone": "+19015550004",
    "equipment_type": "Dry Van",
    "status": "hos_reset",
    "hours_remaining": 0.0,
    "current_location": "Atlanta, GA",
    "current_lat": 33.7490,
    "current_lon": -84.3880,
    "total_revenue_ytd": 71400,
    "total_loads_ytd": 52,
  },
  {
    "name": "Mike Torres",
    "phone": "+19015550005",
    "equipment_type": "Step Deck",
    "status": "available",
    "hours_remaining": 10.0,
    "current_location": "Chicago, IL",
    "current_lat": 41.8781,
    "current_lon": -87.6298,
    "total_revenue_ytd": 55100,
    "total_loads_ytd": 38,
  },
]


def _seed_drivers_if_empty() -> None:
  client = get_supabase_client()
  existing = client.table("drivers").select("id").limit(1).execute()
  if not existing.data:
    client.table("drivers").insert(SEED_DRIVERS).execute()


_seed_lock = asyncio.Lock()
_seeded = False


async def ensure_seeded() -> None:
  global _seeded
  async with _seed_lock:
    if _seeded:
      return
    await asyncio.to_thread(_seed_drivers_if_empty)
    _seeded = True


@asynccontextmanager
async def lifespan(app: FastAPI):
  global _latest_top_markets, _latest_state_grades
  await ensure_seeded()
  try:
    _latest_top_markets = await asyncio.to_thread(_get_top_10_markets_sync)
    _latest_state_grades = await asyncio.to_thread(_get_state_grades_sync)
    app.state.top_markets = _latest_top_markets
    app.state.state_grades = _latest_state_grades
  except Exception:
    app.state.top_markets = []
    app.state.state_grades = []
    _latest_top_markets = []
    _latest_state_grades = []
  yield


app = FastAPI(title="MileMind", version="1.0.0", lifespan=lifespan)

app.add_middleware(
  CORSMiddleware,
  allow_origins=["*"],
  allow_credentials=True,
  allow_methods=["*"],
  allow_headers=["*"],
)

_geolocator = Nominatim(user_agent="milemind-fleet-dispatch")
_geocode = RateLimiter(_geolocator.geocode, min_delay_seconds=1.0)

_latest_top_markets: list[dict[str, Any]] = []
_latest_state_grades: list[dict[str, Any]] = []


@dataclass
class RunSession:
  queue: asyncio.Queue[dict[str, Any]]
  config: dict[str, Any]
  graph: Any
  on_event: Callable[..., Awaitable[None]]


runs: dict[str, RunSession] = {}
event_queues: dict[str, asyncio.Queue[dict[str, Any]]] = {}


class RunRequest(BaseModel):
  driver_id: str
  driver_name: str
  driver_phone: str
  driver_location: str
  equipment_type: str = "Dry Van"
  hours_remaining: float = 11.0
  requirements: list[str] = Field(default_factory=list)
  company_id: str = "default"


class SelectLoadRequest(BaseModel):
  thread_id: str
  driver_id: str


class DriverCreate(BaseModel):
  name: str
  phone: str
  email: str | None = None
  license_class: str = "CDL-A"
  endorsements: list[str] = Field(default_factory=list)
  equipment_type: str = "Dry Van"
  status: str = "available"
  hours_remaining: float = 11.0
  current_location: str | None = None
  current_lat: float | None = None
  current_lon: float | None = None


class DriverPatch(BaseModel):
  status: str | None = None
  current_location: str | None = None
  current_lat: float | None = None
  current_lon: float | None = None
  hours_remaining: float | None = None


async def _geocode_location(location: str) -> tuple[float, float]:
  def _lookup() -> tuple[float, float]:
    result = _geocode(location)
    if result is None:
      raise ValueError(f"Could not geocode location: {location}")
    return float(result.latitude), float(result.longitude)

  return await asyncio.to_thread(_lookup)


def _load_matches_id(load: dict[str, Any], load_id: str) -> bool:
  return str(load.get("id") or load.get("load_id") or "") == load_id


def _nested_row(value: Any) -> dict[str, Any]:
  if isinstance(value, list):
    return value[0] if value else {}
  return value if isinstance(value, dict) else {}


def _flatten_active_load(row: dict[str, Any]) -> dict[str, Any]:
  """Merge assigned_loads row with joined loads + drivers fields."""
  load = _nested_row(row.get("loads"))
  driver = _nested_row(row.get("drivers"))
  gross = float(row.get("gross_rate") or 0)
  miles = float(load.get("miles") or 0)
  rpm = float(load.get("rate_per_mile") or 0)
  if not rpm and miles > 0 and gross > 0:
    rpm = round(gross / miles, 2)

  origin_city = load.get("origin_city") or ""
  origin_state = load.get("origin_state") or ""
  dest_city = load.get("destination_city") or ""
  dest_state = load.get("destination_state") or ""

  return {
    "id": row.get("id"),
    "load_id": row.get("load_id"),
    "driver_id": row.get("driver_id"),
    "status": row.get("status"),
    "gross_rate": gross,
    "net_profit": row.get("net_profit"),
    "deadhead_miles": row.get("deadhead_miles"),
    "assigned_at": row.get("assigned_at"),
    "miles": miles,
    "origin_city": origin_city,
    "origin_state": origin_state,
    "destination_city": dest_city,
    "destination_state": dest_state,
    "equipment": load.get("equipment") or driver.get("equipment_type") or "Dry Van",
    "rate_per_mile": rpm,
    "pickup_from": load.get("pickup_from"),
    "pickup_to": load.get("pickup_to"),
    "delivery_from": load.get("delivery_from"),
    "delivery_to": load.get("delivery_to"),
    "driver_name": driver.get("name"),
    "drivers": driver,
    "loads": load,
  }


def _fetch_active_loads(client: Any) -> list[dict[str, Any]]:
  rows = (
    client.table("assigned_loads")
    .select(
      "id, load_id, driver_id, status, gross_rate, net_profit, deadhead_miles, assigned_at, "
      "loads(miles, origin_city, origin_state, destination_city, destination_state, equipment, rate_per_mile, pickup_from, pickup_to, delivery_from, delivery_to), "
      "drivers(name, phone, equipment_type)"
    )
    .eq("status", "assigned")
    .execute()
    .data
    or []
  )
  return [_flatten_active_load(row) for row in rows]


async def _run_pipeline_until_gate(thread_id: str, initial_state: MileMindState) -> None:
  """Run discovery → calculator → market; stream events until human gate."""
  global _latest_top_markets, _latest_state_grades
  session = runs[thread_id]

  try:
    await session.graph.ainvoke(initial_state, session.config)
    snapshot = await session.graph.aget_state(session.config)
    values = snapshot.values or {}
    ranked_loads = values.get("ranked_loads") or []
    top_markets = values.get("top_markets") or []
    _latest_top_markets = top_markets
    try:
      _latest_state_grades = await asyncio.to_thread(_get_state_grades_sync)
    except Exception:
      pass

    await session.queue.put(
      {
        "agent": "supervisor",
        "status": "completed",
        "message": f"{len(ranked_loads)} loads ranked — awaiting selection",
        "progress": 100,
        "type": "loads_ready",
        "data": {"loads": ranked_loads},
      }
    )
    if top_markets:
      await session.queue.put(
        {
          "agent": "supervisor",
          "status": "completed",
          "message": f"Top {len(top_markets)} markets ready",
          "progress": 100,
          "type": "markets_ready",
          "data": {"markets": top_markets},
        }
      )
  except Exception as exc:
    await session.queue.put(
      {
        "agent": "supervisor",
        "status": "error",
        "message": str(exc),
        "progress": 100,
        "type": "log",
        "data": {},
      }
    )
  finally:
    await session.queue.put(
      {
        "agent": "supervisor",
        "status": "completed",
        "message": "Pipeline paused for load selection",
        "progress": 100,
        "type": "complete",
        "data": {"thread_id": thread_id},
      }
    )


async def _resume_after_selection(thread_id: str) -> None:
  """Resume past human_gate → notification, streaming to the original queue.

  Reuses the request graph (built with the same on_event callback bound to this
  thread's queue) so notification events reach the still-open SSE stream.
  """
  session = runs[thread_id]
  try:
    await session.graph.ainvoke(None, session.config)
  except Exception as exc:
    await session.queue.put(
      {
        "agent": "notification",
        "status": "error",
        "message": str(exc),
        "progress": 100,
        "type": "log",
        "data": {},
      }
    )
    raise


@app.post("/api/run")
async def start_run(body: RunRequest, background_tasks: BackgroundTasks) -> dict[str, str]:
  thread_id = str(uuid.uuid4())
  queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
  config = {"configurable": {"thread_id": thread_id}}

  async def on_event(**event: Any) -> None:
    await queue.put(event)

  request_graph = create_graph(on_event=on_event)
  event_queues[thread_id] = queue
  runs[thread_id] = RunSession(
    queue=queue,
    config=config,
    graph=request_graph,
    on_event=on_event,
  )

  try:
    driver_lat, driver_lon = await _geocode_location(body.driver_location)
  except ValueError as exc:
    runs.pop(thread_id, None)
    event_queues.pop(thread_id, None)
    raise HTTPException(status_code=400, detail=str(exc)) from exc

  initial_state = build_initial_state(
    company_id=body.company_id,
    driver_id=body.driver_id,
    driver_name=body.driver_name,
    driver_phone=body.driver_phone,
    driver_location=body.driver_location,
    driver_lat=driver_lat,
    driver_lon=driver_lon,
    equipment_type=body.equipment_type,
    hours_remaining=body.hours_remaining,
    requirements=body.requirements,
  )

  background_tasks.add_task(_run_pipeline_until_gate, thread_id, initial_state)
  return {"thread_id": thread_id}


@app.get("/api/stream/{thread_id}")
async def stream_events(thread_id: str) -> StreamingResponse:
  async def generate():
    queue = event_queues.get(thread_id)
    if not queue:
      yield f"data: {json.dumps({'type': 'error', 'message': 'thread not found'})}\n\n"
      return

    while True:
      try:
        event = await asyncio.wait_for(queue.get(), timeout=30.0)
        yield f"data: {json.dumps(event, default=str)}\n\n"
        # Stream stays open through the human_gate pause (type="complete").
        # It closes only after the notification agent finishes (type="notified").
        if event.get("type") == "notified":
          break
      except asyncio.TimeoutError:
        yield f"data: {json.dumps({'type': 'ping'})}\n\n"

  return StreamingResponse(
    generate(),
    media_type="text/event-stream",
    headers={
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*",
    },
  )


@app.get("/api/loads/ranked/{thread_id}")
async def get_ranked_loads(thread_id: str) -> dict[str, Any]:
  session = runs.get(thread_id)
  if session is None:
    raise HTTPException(status_code=404, detail="Unknown thread_id")

  snapshot = await graph.aget_state(session.config)
  values = snapshot.values or {}
  return {
    "thread_id": thread_id,
    "ranked_loads": values.get("ranked_loads") or [],
    "top_markets": values.get("top_markets") or [],
    "diesel_price": values.get("diesel_price"),
  }


@app.post("/api/loads/select/{load_id}")
async def select_load(
  load_id: str,
  body: SelectLoadRequest,
  background_tasks: BackgroundTasks,
) -> dict[str, Any]:
  session = runs.get(body.thread_id)
  if session is None:
    raise HTTPException(status_code=404, detail="Unknown thread_id")

  snapshot = await graph.aget_state(session.config)
  values = snapshot.values or {}
  ranked_loads = values.get("ranked_loads") or []
  selected = next((load for load in ranked_loads if _load_matches_id(load, load_id)), None)
  if selected is None:
    raise HTTPException(status_code=404, detail=f"Load {load_id} not in ranked results")

  if body.driver_id and body.driver_id != values.get("driver_id"):
    raise HTTPException(status_code=400, detail="driver_id does not match run")

  await graph.aupdate_state(session.config, {"selected_load": selected})
  background_tasks.add_task(_resume_after_selection, body.thread_id)
  return {
    "thread_id": body.thread_id,
    "load_id": load_id,
    "status": "resuming",
    "message": "Notification agent started",
  }


@app.get("/api/markets/top10")
async def get_top_markets() -> dict[str, Any]:
  return {"markets": _latest_top_markets}


@app.get("/api/markets/state-grades")
async def get_state_grades() -> dict[str, Any]:
  return {"states": _latest_state_grades}


@app.get("/api/fleet/dashboard")
async def fleet_dashboard() -> dict[str, Any]:
  client = get_supabase_client()
  drivers = client.table("drivers").select("*").execute().data or []
  active_loads = _fetch_active_loads(client)
  notifications = (
    client.table("notifications")
    .select("*")
    .order("sent_at", desc=True)
    .limit(10)
    .execute()
    .data
    or []
  )

  today = date.today().isoformat()
  assigned_today = (
    client.table("assigned_loads")
    .select("gross_rate, net_profit, market_score, deadhead_miles")
    .gte("assigned_at", today)
    .execute()
    .data
    or []
  )

  available = sum(1 for d in drivers if d.get("status") == "available")
  on_load = sum(1 for d in drivers if d.get("status") == "on_load")
  hos_reset = sum(1 for d in drivers if d.get("status") == "hos_reset")

  revenue_today = sum(float(row.get("gross_rate") or 0) for row in assigned_today)
  net_today = [float(row.get("net_profit") or 0) for row in assigned_today if row.get("net_profit")]
  market_scores = [
    float(row.get("market_score") or 0) for row in assigned_today if row.get("market_score")
  ]
  deadhead = [float(row.get("deadhead_miles") or 0) for row in assigned_today]

  top_driver = max(drivers, key=lambda d: float(d.get("total_revenue_ytd") or 0), default=None)

  return {
    "total_drivers": len(drivers),
    "available_drivers": available,
    "on_load_drivers": on_load,
    "hos_reset_drivers": hos_reset,
    "total_revenue_today": revenue_today,
    "total_revenue_week": revenue_today,
    "total_revenue_month": revenue_today,
    "total_loads_today": len(assigned_today),
    "avg_net_profit_today": (sum(net_today) / len(net_today)) if net_today else 0,
    "avg_market_score": (sum(market_scores) / len(market_scores)) if market_scores else 0,
    "empty_miles_pct": 16.7,
    "diesel_price_today": None,
    "top_performing_driver": top_driver,
    "active_loads": active_loads,
    "recent_notifications": notifications,
  }


@app.get("/api/fleet/drivers")
async def list_drivers() -> dict[str, Any]:
  client = get_supabase_client()
  drivers = client.table("drivers").select("*").order("name").execute().data or []
  return {"drivers": drivers}


@app.get("/api/fleet/drivers/{driver_id}")
async def get_driver(driver_id: str) -> dict[str, Any]:
  client = get_supabase_client()
  driver = (
    client.table("drivers").select("*").eq("id", driver_id).limit(1).execute().data or []
  )
  if not driver:
    raise HTTPException(status_code=404, detail="Driver not found")

  history = (
    client.table("assigned_loads")
    .select("*")
    .eq("driver_id", driver_id)
    .order("assigned_at", desc=True)
    .execute()
    .data
    or []
  )
  return {"driver": driver[0], "load_history": history}


@app.post("/api/fleet/drivers")
async def create_driver(body: DriverCreate) -> dict[str, Any]:
  client = get_supabase_client()
  row = body.model_dump(exclude_none=True)
  result = client.table("drivers").insert(row).execute()
  return {"driver": (result.data or [row])[0]}


@app.patch("/api/fleet/drivers/{driver_id}")
async def patch_driver(driver_id: str, body: DriverPatch) -> dict[str, Any]:
  client = get_supabase_client()
  updates = body.model_dump(exclude_none=True)
  if not updates:
    raise HTTPException(status_code=400, detail="No fields to update")

  result = (
    client.table("drivers")
    .update(updates)
    .eq("id", driver_id)
    .execute()
  )
  if not result.data:
    raise HTTPException(status_code=404, detail="Driver not found")
  return {"driver": result.data[0]}


@app.get("/api/fleet/loads/active")
async def active_loads() -> dict[str, Any]:
  client = get_supabase_client()
  return {"loads": _fetch_active_loads(client)}


@app.get("/api/fleet/loads/history")
async def load_history() -> dict[str, Any]:
  client = get_supabase_client()
  loads = (
    client.table("assigned_loads")
    .select("*, drivers(name, phone)")
    .neq("status", "assigned")
    .order("assigned_at", desc=True)
    .limit(100)
    .execute()
    .data
    or []
  )
  return {"loads": loads}


@app.get("/api/fleet/revenue")
async def fleet_revenue() -> dict[str, Any]:
  client = get_supabase_client()
  rows = (
    client.table("assigned_loads")
    .select("assigned_at, gross_rate, net_profit, deadhead_miles, diesel_price_at_assignment")
    .order("assigned_at", desc=True)
    .limit(500)
    .execute()
    .data
    or []
  )

  today = date.today()
  week_start = today - timedelta(days=today.weekday())
  month_start = today.replace(day=1)

  def _sum_period(start: date) -> dict[str, Any]:
    period_rows = [
      row
      for row in rows
      if row.get("assigned_at") and str(row["assigned_at"])[:10] >= start.isoformat()
    ]
    gross = sum(float(row.get("gross_rate") or 0) for row in period_rows)
    net = sum(float(row.get("net_profit") or 0) for row in period_rows)
    return {
      "loads": len(period_rows),
      "gross_revenue": gross,
      "net_profit": net,
      "avg_net_profit": (net / len(period_rows)) if period_rows else 0,
    }

  return {
    "day": _sum_period(today),
    "week": _sum_period(week_start),
    "month": _sum_period(month_start),
    "records": rows,
  }


@app.get("/api/fleet/notifications")
async def fleet_notifications() -> dict[str, Any]:
  client = get_supabase_client()
  rows = (
    client.table("notifications")
    .select("*, drivers(name, phone)")
    .order("sent_at", desc=True)
    .limit(100)
    .execute()
    .data
    or []
  )
  return {"notifications": rows}


if __name__ == "__main__":
  import uvicorn

  uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
