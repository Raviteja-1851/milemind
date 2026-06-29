"""Discovery Agent — find qualifying loads for a selected driver."""

from __future__ import annotations

import json
import os
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from langchain_core.messages import HumanMessage, ToolMessage
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

from backend.agents.llm_router import LLMRouter
from backend.models.state import MileMindState
from backend.tools import DISCOVERY_TOOLS

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

DISCOVERY_SYSTEM_PROMPT = """
You are MileMind's Discovery Agent for a fleet management system.

A dispatcher has selected a driver. Find the best available loads for that driver right now.

Rules:
- You MUST call find_nearby_loads to retrieve loads — never invent load data
- Match driver equipment type exactly
- Enforce HOS: max total miles = hours_remaining * 55
- Filter loads requiring uncertified endorsements
- Return top 30 sorted by gross rate DESC
- Always include deadhead_miles in every load
"""

EventCallback = Callable[..., Awaitable[None] | None]


class DiscoveryAgentError(Exception):
  """Raised when the discovery agent did not return loads via tools."""


async def _noop_event(**_kwargs: Any) -> None:
  return None


def _parse_tool_content(content: Any) -> Any:
  if isinstance(content, str):
    return json.loads(content)
  return content


def extract_loads_from_agent(messages: list[Any]) -> list[dict[str, Any]]:
  """Extract load list from find_nearby_loads ToolMessage results."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "find_nearby_loads":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if isinstance(content, list):
        return content
    except Exception:
      continue

  for msg in reversed(messages):
    if isinstance(msg, ToolMessage):
      try:
        content = _parse_tool_content(msg.content)
        if isinstance(content, list):
          return content
      except Exception:
        continue

  return []


async def get_discovery_mcp_tools() -> list[Any]:
  """Load Supabase MCP tools for the discovery agent."""
  if not SUPABASE_URL or not SUPABASE_KEY:
    return []

  base_url = SUPABASE_URL
  if base_url.endswith("/rest/v1"):
    base_url = base_url[: -len("/rest/v1")]

  client = MultiServerMCPClient(
    {
      "supabase": {
        "transport": "streamable_http",
        "url": f"{base_url}/mcp",
        "headers": {"Authorization": f"Bearer {SUPABASE_KEY}"},
      }
    }
  )
  try:
    return list(await client.get_tools())
  except Exception:
    return []


async def get_discovery_tools() -> list[Any]:
  """Discovery tools: local Supabase search tools plus optional MCP tools."""
  tools: list[Any] = list(DISCOVERY_TOOLS)
  mcp_tools = await get_discovery_mcp_tools()
  existing_names = {tool.name for tool in tools}
  for mcp_tool in mcp_tools:
    if mcp_tool.name not in existing_names:
      tools.append(mcp_tool)
  return tools


async def create_discovery_agent():
  """Create the Discovery react agent (Featherless Qwen3-8B, Supabase tools)."""
  llm = await LLMRouter().get_llm("fast")
  tools = await get_discovery_tools()
  return create_react_agent(llm, tools, prompt=DISCOVERY_SYSTEM_PROMPT)


async def _emit(
  on_event: EventCallback | None,
  *,
  status: str,
  message: str,
  progress: int = 0,
  event_type: str = "log",
  data: dict[str, Any] | None = None,
) -> None:
  if on_event is None:
    return
  result = on_event(
    agent="discovery",
    status=status,
    message=message,
    progress=progress,
    type=event_type,
    data=data or {},
  )
  if result is not None:
    await result


async def run_discovery(
  state: MileMindState,
  on_event: EventCallback | None = None,
) -> dict[str, Any]:
  """Run the Discovery agent — loads come only from agent tool calls."""
  emit = on_event or _noop_event
  driver_name = state.get("driver_name", "Driver")
  driver_location = state.get("driver_location", "unknown")
  equipment = state.get("equipment_type", "Dry Van")
  hours = state.get("hours_remaining", 0.0)
  requirements = state.get("requirements") or []

  await _emit(
    emit,
    status="started",
    message=f"Finding loads for {driver_name} in {driver_location}...",
    progress=0,
  )

  try:
    agent = await create_discovery_agent()
    task = HumanMessage(
      content=(
        f"Find available loads for {driver_name}.\n"
        f"Location: {driver_location}\n"
        f"Lat/Lon: {state['driver_lat']}, {state['driver_lon']}\n"
        f"Equipment: {equipment}\n"
        f"HOS hours remaining: {hours}\n"
        f"Requirements: {requirements or []}\n"
        "Call find_nearby_loads tool now.\n"
        "Return the list of qualifying loads."
      )
    )

    await _emit(
      emit,
      status="running",
      message=f"Applying {equipment} filter...",
      progress=25,
    )
    await _emit(
      emit,
      status="running",
      message=f"Applying HOS filter ({hours}hrs remaining)...",
      progress=40,
    )

    agent_result = await agent.ainvoke({"messages": [task]})
    messages = agent_result.get("messages", [])

    await _emit(
      emit,
      status="running",
      message="Querying Supabase load board via agent...",
      progress=55,
    )

    candidate_loads = extract_loads_from_agent(messages)
    if not candidate_loads:
      raise DiscoveryAgentError(
        "Discovery agent did not return loads from find_nearby_loads. "
        "The agent must call find_nearby_loads and return tool results."
      )

    await _emit(
      emit,
      status="running",
      message=f"Found {len(candidate_loads)} raw candidates",
      progress=70,
    )
    await _emit(
      emit,
      status="running",
      message=f"{len(candidate_loads)} loads qualify — sending to calculator",
      progress=90,
    )
    await _emit(
      emit,
      status="completed",
      message=f"Discovery complete — {len(candidate_loads)} candidate loads",
      progress=100,
      event_type="log",
      data={"count": len(candidate_loads)},
    )

    return {
      "candidate_loads": candidate_loads,
      "messages": messages,
    }
  except Exception as exc:
    await _emit(
      emit,
      status="error",
      message=str(exc),
      progress=100,
      event_type="log",
    )
    raise
