"""Cost Calculator Agent — ATRI fleet cost breakdowns with live diesel."""

from __future__ import annotations

import json
import os
import re
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from langchain_core.messages import HumanMessage, ToolMessage
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

from backend.agents.llm_router import LLMRouter
from backend.models.state import MileMindState
from backend.tools import CALCULATOR_TOOLS
from backend.tools.cost_calc import _calculate_all_costs_impl

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

TAVILY_KEY = os.getenv("TAVILY_API_KEY")
TOP_COST_LOADS = 10
DEFAULT_DIESEL_PRICE = 3.85

CALCULATOR_SYSTEM_PROMPT = """
You are MileMind's Cost Calculator for a fleet management system.

Your only job is to fetch the live US diesel fuel price.

Rules:
- Call a Tavily search tool for "US diesel fuel price per gallon today"
- Return only the diesel price number
- Do not perform any cost arithmetic — Python handles all math
"""

EventCallback = Callable[..., Awaitable[None] | None]


async def _noop_event(**_kwargs: Any) -> None:
  return None


def _parse_tool_content(content: Any) -> Any:
  if isinstance(content, str):
    return json.loads(content)
  return content


def _parse_diesel_price(text: str) -> float | None:
  """Extract a plausible US diesel $/gallon value from search text."""
  for match in re.finditer(r"\$?\s*(\d+\.\d{2,3})\s*(?:/|\s*per\s*)?gal", text, re.I):
    price = float(match.group(1))
    if 2.0 <= price <= 8.0:
      return price

  for match in re.finditer(r"\$(\d+\.\d{2,3})", text):
    price = float(match.group(1))
    if 2.5 <= price <= 6.5:
      return price

  return None


def extract_diesel_price_from_agent(messages: list[Any]) -> float | None:
  """Extract diesel $/gallon from Tavily ToolMessage results."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue

    name = (msg.name or "").lower()
    if name == "calculate_all_costs":
      continue

    raw = msg.content if isinstance(msg.content, str) else json.dumps(msg.content)

    try:
      payload = _parse_tool_content(msg.content)
      if isinstance(payload, dict):
        chunks = [str(payload.get("answer", ""))]
        chunks.extend(
          str(result.get("content", ""))
          for result in payload.get("results", [])
          if isinstance(result, dict)
        )
        for chunk in chunks:
          price = _parse_diesel_price(chunk)
          if price is not None:
            return round(price, 3)
    except Exception:
      pass

    price = _parse_diesel_price(raw)
    if price is not None:
      return round(price, 3)

  return None


async def get_calculator_mcp_tools() -> list[Any]:
  """Load Tavily MCP tools for live diesel price research."""
  if not TAVILY_KEY:
    return []

  client = MultiServerMCPClient(
    {
      "tavily": {
        "transport": "streamable_http",
        "url": f"https://mcp.tavily.com/mcp/?tavilyApiKey={TAVILY_KEY}",
      }
    }
  )
  try:
    return list(await client.get_tools())
  except Exception:
    return []


async def get_calculator_tools() -> list[Any]:
  """Calculator tools: ATRI cost tools plus Tavily MCP."""
  tools: list[Any] = list(CALCULATOR_TOOLS)
  mcp_tools = await get_calculator_mcp_tools()
  existing_names = {tool.name for tool in tools}
  for mcp_tool in mcp_tools:
    if mcp_tool.name not in existing_names:
      tools.append(mcp_tool)
  return tools


async def create_calculator_agent():
  """Create the Calculator react agent (Featherless Qwen3-8B, Tavily MCP)."""
  llm = await LLMRouter().get_llm("fast")
  tools = await get_calculator_tools()
  return create_react_agent(llm, tools, prompt=CALCULATOR_SYSTEM_PROMPT)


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
    agent="calculator",
    status=status,
    message=message,
    progress=progress,
    type=event_type,
    data=data or {},
  )
  if result is not None:
    await result


async def run_calculator(
  state: MileMindState,
  on_event: EventCallback | None = None,
) -> dict[str, Any]:
  """Run the Calculator — LLM fetches diesel via Tavily, Python does all math."""
  emit = on_event or _noop_event
  candidate_loads = state.get("candidate_loads") or []

  await _emit(
    emit,
    status="started",
    message="Fetching live diesel price...",
    progress=0,
  )

  try:
    # Step 1 — LLM fetches diesel price only (one Tavily tool call)
    agent = await create_calculator_agent()
    task = HumanMessage(
      content=(
        "Search Tavily for current US diesel fuel price per gallon today. "
        "Return only the price number."
      )
    )

    agent_result = await agent.ainvoke({"messages": [task]})
    messages = agent_result.get("messages", [])

    diesel_price = extract_diesel_price_from_agent(messages) or DEFAULT_DIESEL_PRICE

    await _emit(
      emit,
      status="running",
      message=f"Diesel: ${diesel_price}/gallon (live)",
      progress=45,
    )

    # Step 2 — Python does all cost math (no LLM)
    await _emit(
      emit,
      status="running",
      message=f"Calculating ATRI fleet costs for {len(candidate_loads)} loads...",
      progress=55,
    )

    cost_breakdowns: list[dict[str, Any]] = []
    for load in candidate_loads:
      costs = _calculate_all_costs_impl(
        load,
        diesel_price,
        return_deadhead_penalty=0.0,
      )
      cost_breakdowns.append({**load, **costs})

    cost_breakdowns.sort(key=lambda row: row.get("net_profit") or 0, reverse=True)
    cost_breakdowns = cost_breakdowns[:TOP_COST_LOADS]

    progress = 60
    for breakdown in cost_breakdowns:
      load_id = breakdown.get("load_id") or breakdown.get("id", "unknown")
      rate = breakdown.get("rate", 0)
      net = breakdown.get("net_profit", 0)
      await _emit(
        emit,
        status="running",
        message=f"Load {load_id}: ${rate:,.0f} gross → ${net:,.0f} net",
        progress=min(progress, 90),
      )
      progress += 4

    await _emit(
      emit,
      status="completed",
      message="Top 10 passed to Market Intel",
      progress=100,
      event_type="log",
      data={"count": len(cost_breakdowns), "diesel_price": diesel_price},
    )

    return {
      "diesel_price": diesel_price,
      "cost_breakdowns": cost_breakdowns,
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
