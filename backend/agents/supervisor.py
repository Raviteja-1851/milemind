"""LangGraph supervisor — discovery → calculator → market → human gate → notification."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, StateGraph

from backend.agents.calculator import run_calculator
from backend.agents.discovery import run_discovery
from backend.agents.market import run_market
from backend.agents.notification import run_notification
from backend.models.state import MileMindState

EventCallback = Callable[..., Awaitable[None] | None]

# Shared across all graph instances so per-request streaming graphs and the
# module-level resume graph read/write the same thread checkpoint state.
_checkpointer = MemorySaver()


def human_gate_node(state: MileMindState) -> dict[str, Any]:
  """Checkpoint node — graph pauses before this until dispatcher selects a load."""
  _ = state
  return {}


def build_initial_state(**overrides: Any) -> MileMindState:
  """Build a MileMindState with pipeline defaults; override driver/input fields."""
  state: dict[str, Any] = {
    "company_id": "",
    "driver_id": "",
    "driver_name": "",
    "driver_phone": "",
    "driver_location": "",
    "driver_lat": 0.0,
    "driver_lon": 0.0,
    "equipment_type": "Dry Van",
    "hours_remaining": 11.0,
    "requirements": [],
    "candidate_loads": [],
    "cost_breakdowns": [],
    "market_scores": {},
    "ranked_loads": [],
    "top_markets": [],
    "diesel_price": 0.0,
    "selected_load": {},
    "notification_sent": False,
    "notification_sid": "",
    "scheduled_reminders": [],
    "messages": [],
  }
  state.update(overrides)
  return state  # type: ignore[return-value]


def create_graph(on_event: EventCallback | None = None):
  """Compile the MileMind pipeline with MemorySaver and human-in-the-loop gate."""
  async def discovery_node(state: MileMindState) -> dict[str, Any]:
    return await run_discovery(state, on_event=on_event)

  async def calculator_node(state: MileMindState) -> dict[str, Any]:
    return await run_calculator(state, on_event=on_event)

  async def market_node(state: MileMindState) -> dict[str, Any]:
    return await run_market(state, on_event=on_event)

  async def notification_node(state: MileMindState) -> dict[str, Any]:
    return await run_notification(state, on_event=on_event)

  workflow = StateGraph(MileMindState)

  workflow.add_node("discovery", discovery_node)
  workflow.add_node("calculator", calculator_node)
  workflow.add_node("market", market_node)
  workflow.add_node("human_gate", human_gate_node)
  workflow.add_node("notification", notification_node)

  workflow.set_entry_point("discovery")
  workflow.add_edge("discovery", "calculator")
  workflow.add_edge("calculator", "market")
  workflow.add_edge("market", "human_gate")
  workflow.add_edge("human_gate", "notification")
  workflow.add_edge("notification", END)

  return workflow.compile(
    checkpointer=_checkpointer,
    interrupt_before=["human_gate"],
  )


graph = create_graph()
