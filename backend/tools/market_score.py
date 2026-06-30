"""Market health scoring, load ranking, and top market analysis."""

from __future__ import annotations

import asyncio
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from langchain_core.tools import tool

try:
  from .cost_calc import _calculate_return_penalty_impl
  from .load_search import _get_outbound_stats_sync
except ImportError:
  from cost_calc import _calculate_return_penalty_impl
  from load_search import _get_outbound_stats_sync

PAGE_SIZE = 1000
TOP_MARKET_LIMIT = 10
DEFAULT_RANK_LIMIT = 5


def _calculate_lane_balance_impl(inbound_count: int, outbound_count: int) -> float:
  return min(
    inbound_count / max(outbound_count, 1),
    outbound_count / max(inbound_count, 1),
  )


@tool
def calculate_lane_balance(inbound_count: int, outbound_count: int) -> float:
  """
  Calculate lane balance between inbound and outbound freight.

  Args:
    inbound_count: Loads arriving to the city
    outbound_count: Loads leaving the city

  Returns:
    Balance ratio from 0.0 to 1.0 (1.0 = perfectly balanced)
  """
  return _calculate_lane_balance_impl(inbound_count, outbound_count)


def _calculate_market_health_impl(
  outbound_count: int,
  inbound_count: int,
  avg_rpm: float,
  sentiment_score: float = 0.0,
) -> dict[str, Any]:
  outbound_score = min(outbound_count / 100.0, 1.0) * 35.0
  rate_score = min(avg_rpm / 3.0, 1.0) * 35.0
  lane_balance = _calculate_lane_balance_impl(inbound_count, outbound_count)
  balance_score = lane_balance * 20.0
  sentiment = max(0.0, min(10.0, sentiment_score))
  market_health = outbound_score + rate_score + balance_score + sentiment

  return {
    "outbound_count": outbound_count,
    "inbound_count": inbound_count,
    "avg_rpm": round(avg_rpm, 2),
    "outbound_score": round(outbound_score, 2),
    "rate_score": round(rate_score, 2),
    "lane_balance": round(lane_balance, 4),
    "balance_score": round(balance_score, 2),
    "sentiment_score": round(sentiment, 2),
    "market_health": round(market_health, 2),
  }


@tool
def calculate_market_health(
  outbound_count: int,
  inbound_count: int,
  avg_rpm: float,
  sentiment_score: float = 0.0,
) -> dict[str, Any]:
  """
  Score destination market health from 0-100 using ATRI lane metrics.

  Args:
    outbound_count: Loads originating from the city
    inbound_count: Loads destined for the city
    avg_rpm: Average rate per mile from the city
    sentiment_score: Tavily market sentiment 0-10 (default 0)

  Returns:
    Dict with market_health score and component breakdown
  """
  return _calculate_market_health_impl(
    outbound_count,
    inbound_count,
    avg_rpm,
    sentiment_score,
  )


def _market_grade(market_score: float) -> str:
  if market_score >= 80:
    return "A"
  if market_score >= 60:
    return "B"
  if market_score >= 40:
    return "C"
  return "D"


def _normalize(value: float, max_value: float) -> float:
  if max_value <= 0:
    return 0.0
  return value / max_value


def _city_key(city: str, state: str) -> tuple[str, str]:
  return city.strip(), state.strip().upper()


def _sentiment_key(city: str, state: str) -> str:
  return f"{city.strip()},{state.strip().upper()}"


def _aggregate_market_stats() -> list[dict[str, Any]]:
  sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "data"))
  from parser import get_supabase_client

  client = get_supabase_client()
  outbound_counts: dict[tuple[str, str], int] = defaultdict(int)
  inbound_counts: dict[tuple[str, str], int] = defaultdict(int)
  rpm_totals: dict[tuple[str, str], float] = defaultdict(float)
  rpm_counts: dict[tuple[str, str], int] = defaultdict(int)
  offset = 0

  while True:
    response = (
      client.table("loads")
      .select(
        "origin_city, origin_state, destination_city, destination_state, rate_per_mile"
      )
      .range(offset, offset + PAGE_SIZE - 1)
      .execute()
    )
    batch = response.data or []
    if not batch:
      break

    for row in batch:
      origin = row.get("origin_city")
      origin_state = row.get("origin_state")
      destination = row.get("destination_city")
      dest_state = row.get("destination_state")
      rpm = row.get("rate_per_mile")

      if origin and origin_state:
        key = _city_key(origin, origin_state)
        outbound_counts[key] += 1
        if rpm is not None:
          rpm_totals[key] += float(rpm)
          rpm_counts[key] += 1

      if destination and dest_state:
        dest_key = _city_key(destination, dest_state)
        inbound_counts[dest_key] += 1

    if len(batch) < PAGE_SIZE:
      break
    offset += PAGE_SIZE

  markets: list[dict[str, Any]] = []
  all_cities = set(outbound_counts) | set(inbound_counts)

  for city, state in all_cities:
    key = (city, state)
    outbound = outbound_counts.get(key, 0)
    inbound = inbound_counts.get(key, 0)
    avg_rpm = (
      rpm_totals[key] / rpm_counts[key]
      if rpm_counts.get(key, 0) > 0
      else 0.0
    )
    markets.append(
      {
        "city": city,
        "state": state,
        "outbound_count": outbound,
        "inbound_count": inbound,
        "avg_rpm": round(avg_rpm, 2),
        "lane_balance": round(_calculate_lane_balance_impl(inbound, outbound), 4),
      }
    )

  return markets


def _score_markets(markets: list[dict[str, Any]]) -> list[dict[str, Any]]:
  if not markets:
    return []

  max_outbound = max(market["outbound_count"] for market in markets)
  max_rpm = max(market["avg_rpm"] for market in markets)

  scored: list[dict[str, Any]] = []
  for market in markets:
    market_score = (
      _normalize(market["outbound_count"], max_outbound) * 0.40
      + _normalize(market["avg_rpm"], max_rpm) * 0.30
      + market["lane_balance"] * 0.30
    ) * 100.0

    entry = dict(market)
    entry["market_score"] = round(market_score, 2)
    entry["grade"] = _market_grade(market_score)
    scored.append(entry)

  scored.sort(key=lambda row: row["market_score"], reverse=True)
  return scored


def _get_top_10_markets_sync() -> list[dict[str, Any]]:
  markets = _aggregate_market_stats()
  return _score_markets(markets)[:TOP_MARKET_LIMIT]


# States rendered on the frontend UsGradeMap tile grid.
MAP_STATE_ABBRS: frozenset[str] = frozenset(
  {
    "AK", "AL", "AR", "AZ", "CA", "CO", "DC", "DE", "FL", "GA", "HI", "IA", "ID",
    "IL", "IN", "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "MS", "MT",
    "NC", "ND", "NE", "NH", "NJ", "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI",
    "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WA", "WI", "WV", "WY",
  }
)


def _aggregate_state_market_stats() -> list[dict[str, Any]]:
  """Roll up city-level load stats to one row per state on the map."""
  city_markets = _aggregate_market_stats()
  top_city: dict[str, tuple[str, int]] = {}
  for market in city_markets:
    state = market["state"]
    outbound = market["outbound_count"]
    if state not in top_city or outbound > top_city[state][1]:
      top_city[state] = (market["city"], outbound)

  outbound: dict[str, int] = defaultdict(int)
  inbound: dict[str, int] = defaultdict(int)
  rpm_totals: dict[str, float] = defaultdict(float)
  rpm_counts: dict[str, int] = defaultdict(int)

  for market in city_markets:
    state = market["state"]
    outbound[state] += market["outbound_count"]
    inbound[state] += market["inbound_count"]
    if market["avg_rpm"] > 0 and market["outbound_count"] > 0:
      rpm_totals[state] += market["avg_rpm"] * market["outbound_count"]
      rpm_counts[state] += market["outbound_count"]

  states: list[dict[str, Any]] = []
  for state in sorted(MAP_STATE_ABBRS):
    ob = outbound.get(state, 0)
    ib = inbound.get(state, 0)
    avg_rpm = rpm_totals[state] / rpm_counts[state] if rpm_counts.get(state) else 0.0
    city = top_city.get(state, (state, 0))[0]
    states.append(
      {
        "state": state,
        "city": city,
        "outbound_count": ob,
        "inbound_count": ib,
        "avg_rpm": round(avg_rpm, 2),
        "lane_balance": round(_calculate_lane_balance_impl(ib, ob), 4),
      }
    )
  return states


def _get_state_grades_sync() -> list[dict[str, Any]]:
  """Letter grade for every state on the map (from loads table aggregates)."""
  return _score_markets(_aggregate_state_market_stats())


@tool
async def get_top_10_markets() -> list[dict[str, Any]]:
  """
  Rank the top 10 US freight markets for carrier expansion.

  Scores cities by normalized outbound demand, average RPM,
  and lane balance from the Supabase load database.

  Returns:
    List of top 10 markets with market_score and letter grade (A-D)
  """
  return await asyncio.to_thread(_get_top_10_markets_sync)


def _ranked_score(net_profit: float, market_health: float) -> float:
  return (net_profit * 0.6) + ((market_health / 100.0) * net_profit * 0.4)


def _normalize_cost_breakdown(breakdown: dict[str, Any]) -> dict[str, Any]:
  """Ensure loaded_miles and miles are both present for downstream consumers."""
  full = dict(breakdown)
  loaded = full.get("loaded_miles")
  miles = full.get("miles")
  if loaded is not None and miles is None:
    full["miles"] = loaded
  elif miles is not None and loaded is None:
    full["loaded_miles"] = miles
  return full


async def _rank_loads_impl(
  cost_breakdowns: list[dict[str, Any]],
  diesel_price: float,
  sentiment_by_city: dict[str, float] | None = None,
  *,
  limit: int = DEFAULT_RANK_LIMIT,
) -> list[dict[str, Any]]:
  sentiments = sentiment_by_city or {}
  ranked: list[dict[str, Any]] = []

  for breakdown in cost_breakdowns:
    city = breakdown.get("destination_city")
    state = breakdown.get("destination_state")
    preliminary_net = float(breakdown.get("net_profit") or 0.0)

    if not city or not state:
      continue

    stats = await asyncio.to_thread(_get_outbound_stats_sync, city, state)
    sentiment = sentiments.get(_sentiment_key(city, state), 0.0)
    health = _calculate_market_health_impl(
      stats["outbound_count"],
      stats["inbound_count"],
      stats["avg_rpm"],
      sentiment_score=sentiment,
    )
    market_health = health["market_health"]
    return_penalty = _calculate_return_penalty_impl(market_health, diesel_price)
    true_net = preliminary_net - return_penalty
    score = _ranked_score(true_net, market_health)

    full_cost = _normalize_cost_breakdown(breakdown)
    ranked.append(
      {
        **full_cost,
        "destination_city": city,
        "destination_state": state,
        "market_health": market_health,
        "market_breakdown": health,
        "return_deadhead_penalty": round(return_penalty, 2),
        "true_net_profit": round(true_net, 2),
        "ranked_score": round(score, 2),
      }
    )

  ranked.sort(key=lambda row: row["ranked_score"], reverse=True)
  return ranked[:limit]


@tool
async def rank_loads(
  cost_breakdowns: list[dict[str, Any]],
  diesel_price: float,
  sentiment_by_city: dict[str, float] | None = None,
  limit: int = 5,
) -> list[dict[str, Any]]:
  """
  Rank loads by true net profit and destination market health.

  Args:
    cost_breakdowns: List of cost breakdown dicts with destination_city,
      destination_state, and preliminary net_profit
    diesel_price: Current diesel price per gallon
    sentiment_by_city: Optional dict mapping 'City,ST' to sentiment 0-10
    limit: Maximum ranked loads to return (default 5)

  Returns:
    Loads sorted by ranked_score with market_health and true_net_profit
  """
  return await _rank_loads_impl(
    cost_breakdowns,
    diesel_price,
    sentiment_by_city,
    limit=limit,
  )


if __name__ == "__main__":
  async def _demo() -> None:
    health = calculate_market_health.invoke(
      {
        "outbound_count": 2380,
        "inbound_count": 2224,
        "avg_rpm": 2.45,
        "sentiment_score": 7.0,
      }
    )
    print("Atlanta market health:")
    print(json.dumps(health, indent=2))

    top_markets = await get_top_10_markets.ainvoke({})
    print(f"\nTop {TOP_MARKET_LIMIT} markets:")
    for market in top_markets[:5]:
      print(
        f"  {market['city']}, {market['state']} | "
        f"score {market['market_score']} ({market['grade']}) | "
        f"{market['outbound_count']} out | ${market['avg_rpm']}/mi"
      )

    sample_breakdowns = [
      {
        "load_id": "L-0069231",
        "destination_city": "Greenville",
        "destination_state": "SC",
        "net_profit": 450.61,
        "rate": 1550,
      },
      {
        "load_id": "L-0000001",
        "destination_city": "Fort Worth",
        "destination_state": "TX",
        "net_profit": 380.0,
        "rate": 1700,
      },
    ]
    ranked = await rank_loads.ainvoke(
      {
        "cost_breakdowns": sample_breakdowns,
        "diesel_price": 3.85,
        "limit": 2,
      }
    )
    print("\nRanked loads:")
    print(json.dumps(ranked, indent=2))

  asyncio.run(_demo())
