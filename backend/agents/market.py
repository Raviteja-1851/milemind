"""Market Intel Agent — destination scoring, load ranking, top markets."""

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
from backend.tools import MARKET_TOOLS

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
TAVILY_KEY = os.getenv("TAVILY_API_KEY")

TOP_RANKED_LOADS = 5

MARKET_SYSTEM_PROMPT = """
You are MileMind's Market Intelligence Agent for a fleet management system.

ATRI 2025: empty miles hit 16.7% in 2024. Company pays driver wages during empty deadhead.

Score each destination market, apply return deadhead penalties, rank loads, and identify
the top US freight markets for carrier expansion.

Rules:
- Use tools for ALL data and arithmetic — never invent stats or scores
- Call tools in this exact order for each unique destination city:
  1. get_outbound_stats(city, state)
  2. get_inbound_count(city, state)
  3. Tavily search for freight market sentiment in that city (score 0-10)
  4. calculate_market_health(outbound_count, inbound_count, avg_rpm, sentiment_score)
- Then for EACH cost breakdown load:
  5. calculate_return_penalty(market_health, diesel_price)
- Then:
  6. rank_loads(cost_breakdowns, diesel_price, sentiment_by_city, limit=5)
     — pass sentiment_by_city as {"City,ST": score} for every destination
  7. get_top_10_markets() for the markets expansion tab
- Never compute market_health, penalties, or ranked_score yourself
"""

EventCallback = Callable[..., Awaitable[None] | None]


class MarketAgentError(Exception):
  """Raised when the market agent did not return required tool results."""


async def _noop_event(**_kwargs: Any) -> None:
  return None


def _parse_tool_content(content: Any) -> Any:
  if isinstance(content, str):
    return json.loads(content)
  return content


def _city_key(city: str, state: str) -> str:
  return f"{city.strip()},{state.strip().upper()}"


def _unique_destinations(
  cost_breakdowns: list[dict[str, Any]],
) -> list[dict[str, str]]:
  seen: set[tuple[str, str]] = set()
  destinations: list[dict[str, str]] = []

  for breakdown in cost_breakdowns:
    city = breakdown.get("destination_city")
    state = breakdown.get("destination_state")
    if not city or not state:
      continue
    key = (city.strip(), state.strip().upper())
    if key in seen:
      continue
    seen.add(key)
    destinations.append({"city": city.strip(), "state": state.strip().upper()})

  return destinations


def extract_market_scores_from_agent(messages: list[Any]) -> dict[str, Any]:
  """Build per-destination market scores from agent ToolMessage results."""
  scores: dict[str, dict[str, Any]] = {}
  city_queue: list[str] = []

  for msg in messages:
    if not isinstance(msg, ToolMessage):
      continue

    name = msg.name or ""
    try:
      content = _parse_tool_content(msg.content)
    except Exception:
      continue

    if name == "get_outbound_stats" and isinstance(content, dict):
      city = content.get("city")
      state = content.get("state")
      if city and state:
        key = _city_key(city, state)
        city_queue.append(key)
        scores[key] = dict(content)

    elif name == "get_inbound_count" and city_queue:
      key = city_queue[-1]
      if isinstance(content, (int, float)):
        scores.setdefault(key, {})["inbound_count"] = int(content)

    elif name == "calculate_market_health" and isinstance(content, dict):
      key = next(
        (
          candidate
          for candidate in reversed(city_queue)
          if candidate in scores and "market_health" not in scores[candidate]
        ),
        None,
      )
      if key:
        scores[key].update(content)

  return scores


def _load_id(row: dict[str, Any]) -> str:
  return str(row.get("load_id") or row.get("id") or "")


def _enrich_ranked_loads(
  ranked_loads: list[dict[str, Any]],
  cost_breakdowns: list[dict[str, Any]],
) -> list[dict[str, Any]]:
  """Merge full calculator cost fields into agent-ranked loads (LLM may pass a subset)."""
  by_id = {_load_id(row): row for row in cost_breakdowns if _load_id(row)}

  # rank_loads may receive incomplete breakdowns (net_profit=0); never let that
  # overwrite the authoritative calculator row.
  market_only = (
    "market_health",
    "market_breakdown",
    "return_deadhead_penalty",
    "ranked_score",
    "destination_city",
    "destination_state",
  )

  enriched: list[dict[str, Any]] = []
  for load in ranked_loads:
    full = by_id.get(_load_id(load), {})
    merged = {**full}
    for key in market_only:
      if key in load:
        merged[key] = load[key]
    merged["destination_city"] = load.get("destination_city") or full.get("destination_city")
    merged["destination_state"] = load.get("destination_state") or full.get("destination_state")
    loaded = merged.get("loaded_miles") or merged.get("miles")
    if loaded is not None:
      merged.setdefault("loaded_miles", loaded)
      merged.setdefault("miles", loaded)
    prelim = float(merged.get("net_profit") or 0.0)
    penalty = float(merged.get("return_deadhead_penalty") or 0.0)
    merged["true_net_profit"] = round(prelim - penalty, 2)
    health = merged.get("market_health")
    if health is not None:
      merged["ranked_score"] = round(
        (merged["true_net_profit"] * 0.6)
        + ((float(health) / 100.0) * merged["true_net_profit"] * 0.4),
        2,
      )
    enriched.append(merged)
  return enriched


def extract_ranked_loads_from_agent(messages: list[Any]) -> list[dict[str, Any]]:
  """Extract the final rank_loads ToolMessage result."""
  ranked: list[dict[str, Any]] = []

  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "rank_loads":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if (
        isinstance(content, list)
        and content
        and isinstance(content[0], dict)
        and "ranked_score" in content[0]
      ):
        return content[:TOP_RANKED_LOADS]
    except Exception:
      continue

  for msg in messages:
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "rank_loads":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if (
        isinstance(content, list)
        and content
        and isinstance(content[0], dict)
        and "ranked_score" in content[0]
      ):
        ranked = content
    except Exception:
      continue

  return ranked[:TOP_RANKED_LOADS]


def extract_top_markets_from_agent(messages: list[Any]) -> list[dict[str, Any]]:
  """Extract get_top_10_markets ToolMessage result."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "get_top_10_markets":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if (
        isinstance(content, list)
        and content
        and isinstance(content[0], dict)
        and "market_score" in content[0]
      ):
        return content
    except Exception:
      continue
  return []


async def get_market_mcp_tools() -> list[Any]:
  """Load Supabase and Tavily MCP tools for the market agent."""
  servers: dict[str, dict[str, Any]] = {}

  if TAVILY_KEY:
    servers["tavily"] = {
      "transport": "streamable_http",
      "url": f"https://mcp.tavily.com/mcp/?tavilyApiKey={TAVILY_KEY}",
    }

  if SUPABASE_URL and SUPABASE_KEY:
    base_url = SUPABASE_URL
    if base_url.endswith("/rest/v1"):
      base_url = base_url[: -len("/rest/v1")]
    servers["supabase"] = {
      "transport": "streamable_http",
      "url": f"{base_url}/mcp",
      "headers": {"Authorization": f"Bearer {SUPABASE_KEY}"},
    }

  if not servers:
    return []

  client = MultiServerMCPClient(servers)
  try:
    return list(await client.get_tools())
  except Exception:
    return []


async def get_market_tools() -> list[Any]:
  """Market tools: scoring/ranking tools plus Supabase and Tavily MCP."""
  tools: list[Any] = list(MARKET_TOOLS)
  mcp_tools = await get_market_mcp_tools()
  existing_names = {tool.name for tool in tools}
  for mcp_tool in mcp_tools:
    if mcp_tool.name not in existing_names:
      tools.append(mcp_tool)
  return tools


async def create_market_agent():
  """Create the Market Intel react agent (Featherless Qwen3-30B, Supabase + Tavily)."""
  llm = await LLMRouter().get_llm("smart")
  tools = await get_market_tools()
  return create_react_agent(llm, tools, prompt=MARKET_SYSTEM_PROMPT)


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
    agent="market",
    status=status,
    message=message,
    progress=progress,
    type=event_type,
    data=data or {},
  )
  if result is not None:
    await result


async def run_market(
  state: MileMindState,
  on_event: EventCallback | None = None,
) -> dict[str, Any]:
  """Run the Market Intel agent — scores and rankings come only from agent tool calls."""
  emit = on_event or _noop_event
  cost_breakdowns = state.get("cost_breakdowns") or []
  diesel_price = float(state.get("diesel_price") or 0.0)
  destinations = _unique_destinations(cost_breakdowns)

  await _emit(
    emit,
    status="started",
    message=f"Scoring {len(destinations)} destination markets...",
    progress=0,
  )

  try:
    agent = await create_market_agent()

    dest_lines = "\n".join(
      f"  - {dest['city']}, {dest['state']}" for dest in destinations
    )
    loads_json = json.dumps(cost_breakdowns, indent=2, default=str)

    task = HumanMessage(
      content=(
        "Score markets and rank loads.\n"
        f"Diesel: ${diesel_price}/gallon.\n"
        f"Destinations: {dest_lines or '(none)'}\n"
        "Call tools in order:\n"
        "a. get_outbound_stats per city\n"
        "b. get_inbound_count per city\n"
        "c. Tavily search per city for sentiment\n"
        "d. calculate_market_health per city\n"
        "e. calculate_return_penalty per load\n"
        "f. rank_loads with all data\n"
        "g. get_top_10_markets\n"
        f"Cost breakdowns:\n{loads_json}"
      )
    )

    await _emit(
      emit,
      status="running",
      message="Querying outbound stats and lane balance...",
      progress=15,
    )

    agent_result = await agent.ainvoke({"messages": [task]})
    messages = agent_result.get("messages", [])

    market_scores = extract_market_scores_from_agent(messages)
    if destinations and not market_scores:
      raise MarketAgentError(
        "Market agent did not return market scores from calculate_market_health. "
        "The agent must call get_outbound_stats, get_inbound_count, Tavily, "
        "and calculate_market_health for each destination."
      )

    progress = 25
    for key, score in market_scores.items():
      outbound = score.get("outbound_count", 0)
      inbound = score.get("inbound_count", 0)
      rpm = score.get("avg_rpm", 0)
      balance = score.get("lane_balance", 0)
      health = score.get("market_health", 0)
      city, _, state = key.partition(",")
      await _emit(
        emit,
        status="running",
        message=f"{city}: {outbound} out | {inbound} in | ${rpm}/mi",
        progress=min(progress, 55),
      )
      progress += 3
      await _emit(
        emit,
        status="running",
        message=f"Lane balance: {balance:.2f}",
        progress=min(progress, 60),
      )
      await _emit(
        emit,
        status="running",
        message=f"Market health: {health}/100",
        progress=min(progress, 65),
      )

    await _emit(
      emit,
      status="running",
      message="Applying return deadhead penalty...",
      progress=70,
    )
    await _emit(
      emit,
      status="running",
      message="(ATRI: 16.7% avg empty miles 2024)",
      progress=72,
    )

    ranked_loads = extract_ranked_loads_from_agent(messages)
    ranked_loads = _enrich_ranked_loads(ranked_loads, cost_breakdowns)
    if not ranked_loads:
      raise MarketAgentError(
        "Market agent did not return ranked loads from rank_loads. "
        "The agent must call calculate_return_penalty per load, then rank_loads."
      )

    for index, load in enumerate(ranked_loads, start=1):
      origin = load.get("origin_city", "?")
      origin_state = load.get("origin_state", "")
      dest = load.get("destination_city", "?")
      dest_state = load.get("destination_state", "")
      net = load.get("true_net_profit", load.get("net_profit", 0))
      score = load.get("ranked_score", 0)
      route = f"{origin}, {origin_state}→{dest}, {dest_state}".replace(", ?", "")
      await _emit(
        emit,
        status="running",
        message=f"#{index}: {route} | ${net:,.0f} | {score}",
        progress=min(72 + index * 4, 88),
      )

    top_markets = extract_top_markets_from_agent(messages)
    if not top_markets:
      raise MarketAgentError(
        "Market agent did not return top markets from get_top_10_markets. "
        "The agent must call get_top_10_markets for the markets tab."
      )

    await _emit(
      emit,
      status="completed",
      message=f"Top {len(ranked_loads)} loads ranked — {len(top_markets)} markets scored",
      progress=100,
      event_type="markets_ready",
      data={"loads": ranked_loads, "markets": top_markets},
    )

    return {
      "market_scores": market_scores,
      "ranked_loads": ranked_loads,
      "top_markets": top_markets,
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
