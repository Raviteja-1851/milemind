"""Load search and market lane statistics via Supabase."""

from __future__ import annotations

import asyncio
import json
import math
import sys
from pathlib import Path
from typing import Any

from langchain_core.tools import tool

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "data"))
from parser import (
  _delivery_window_realistic,
  _normalize_datetime_windows,
  get_supabase_client,
)

DEADHEAD_RADIUS_MI = 200.0
MILES_PER_HOUR = 55.0
PAGE_SIZE = 1000
DEFAULT_RESULT_LIMIT = 30


def _haversine_impl(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
  radius_earth = 3959
  dlat = math.radians(lat2 - lat1)
  dlon = math.radians(lon2 - lon1)
  a = (
    math.sin(dlat / 2) ** 2
    + math.cos(math.radians(lat1))
    * math.cos(math.radians(lat2))
    * math.sin(dlon / 2) ** 2
  )
  return radius_earth * 2 * math.asin(math.sqrt(a))


@tool
def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
  """
  Calculate great-circle distance in miles between two coordinates.

  Args:
    lat1: Latitude of the first point
    lon1: Longitude of the first point
    lat2: Latitude of the second point
    lon2: Longitude of the second point

  Returns:
    Distance in miles
  """
  return _haversine_impl(lat1, lon1, lat2, lon2)


def _apply_requirements_filter(query: Any, driver_requirements: list[str] | None) -> Any:
  requirements = driver_requirements or []
  if not requirements:
    return query.eq("requirements", "None")

  quoted = ",".join(f'"{req}"' for req in requirements)
  return query.or_(f"requirements.eq.None,requirements.in.({quoted})")


def _fetch_equipment_loads(
  client: Any,
  equipment_type: str,
  driver_requirements: list[str] | None,
) -> list[dict[str, Any]]:
  loads: list[dict[str, Any]] = []
  offset = 0

  while True:
    query = client.table("loads").select("*").eq("equipment", equipment_type)
    query = _apply_requirements_filter(query, driver_requirements)
    response = query.range(offset, offset + PAGE_SIZE - 1).execute()
    batch = response.data or []
    if not batch:
      break

    loads.extend(batch)
    if len(batch) < PAGE_SIZE:
      break
    offset += PAGE_SIZE

  return loads


def _find_nearby_loads_sync(
  driver_lat: float,
  driver_lon: float,
  equipment_type: str,
  hours_remaining: float,
  requirements: list[str] | None = None,
  *,
  radius_miles: float = DEADHEAD_RADIUS_MI,
  limit: int = DEFAULT_RESULT_LIMIT,
) -> list[dict[str, Any]]:
  max_range = hours_remaining * MILES_PER_HOUR
  client = get_supabase_client()
  candidates = _fetch_equipment_loads(client, equipment_type, requirements)

  qualified: list[dict[str, Any]] = []
  for load in candidates:
    _normalize_datetime_windows(load)
    if not _delivery_window_realistic(load):
      continue

    origin_lat = load.get("origin_lat")
    origin_lon = load.get("origin_lon")
    loaded_miles = load.get("miles")

    if origin_lat is None or origin_lon is None or loaded_miles is None:
      continue

    deadhead_miles = _haversine_impl(
      driver_lat, driver_lon, float(origin_lat), float(origin_lon)
    )
    if deadhead_miles > radius_miles:
      continue
    if deadhead_miles + float(loaded_miles) > max_range:
      continue

    enriched = dict(load)
    enriched["deadhead_miles"] = round(deadhead_miles, 2)
    qualified.append(enriched)

  qualified.sort(key=lambda row: row.get("rate") or 0, reverse=True)
  return qualified[:limit]


@tool
async def find_nearby_loads(
  driver_lat: float,
  driver_lon: float,
  equipment_type: str,
  hours_remaining: float,
  requirements: list[str] | None = None,
  radius_miles: int = 200,
) -> list[dict[str, Any]]:
  """
  Find available freight loads near a driver.

  Args:
    driver_lat: Driver latitude coordinate
    driver_lon: Driver longitude coordinate
    equipment_type: Truck type (Dry Van, Reefer, Flatbed, etc.)
    hours_remaining: HOS hours left on the driver's clock
    requirements: Special endorsements the driver holds (e.g. Hazmat, Team)
    radius_miles: Search radius in miles from driver location (default 200)

  Returns:
    List of matching loads with deadhead_miles added, sorted by gross rate
  """
  return await asyncio.to_thread(
    _find_nearby_loads_sync,
    driver_lat,
    driver_lon,
    equipment_type,
    hours_remaining,
    requirements,
    radius_miles=float(radius_miles),
  )


def _count_loads(
  client: Any,
  *,
  origin_city: str | None = None,
  origin_state: str | None = None,
  destination_city: str | None = None,
  destination_state: str | None = None,
) -> int:
  query = client.table("loads").select("id", count="exact")
  if origin_city is not None:
    query = query.eq("origin_city", origin_city)
  if origin_state is not None:
    query = query.eq("origin_state", origin_state)
  if destination_city is not None:
    query = query.eq("destination_city", destination_city)
  if destination_state is not None:
    query = query.eq("destination_state", destination_state)

  response = query.limit(0).execute()
  return response.count or 0


def _avg_rpm_from_city(client: Any, city: str, state: str) -> float:
  rpms: list[float] = []
  offset = 0

  while True:
    response = (
      client.table("loads")
      .select("rate_per_mile")
      .eq("origin_city", city)
      .eq("origin_state", state)
      .range(offset, offset + PAGE_SIZE - 1)
      .execute()
    )
    batch = response.data or []
    if not batch:
      break

    for row in batch:
      rpm = row.get("rate_per_mile")
      if rpm is not None:
        rpms.append(float(rpm))

    if len(batch) < PAGE_SIZE:
      break
    offset += PAGE_SIZE

  if not rpms:
    return 0.0
  return sum(rpms) / len(rpms)


def _get_outbound_stats_sync(city: str, state: str) -> dict[str, Any]:
  client = get_supabase_client()
  outbound_count = _count_loads(client, origin_city=city, origin_state=state)
  inbound_count = _count_loads(
    client,
    destination_city=city,
    destination_state=state,
  )
  avg_rpm = _avg_rpm_from_city(client, city, state)

  return {
    "city": city,
    "state": state,
    "outbound_count": outbound_count,
    "inbound_count": inbound_count,
    "avg_rpm": round(avg_rpm, 2),
  }


@tool
async def get_outbound_stats(city: str, state: str) -> dict[str, Any]:
  """
  Get freight market statistics for a US city.

  Args:
    city: City name (e.g. Atlanta)
    state: Two-letter state code (e.g. GA)

  Returns:
    Dict with outbound_count, inbound_count, and avg_rpm ($/mile from city)
  """
  return await asyncio.to_thread(_get_outbound_stats_sync, city, state)


def _get_inbound_count_sync(city: str, state: str) -> int:
  client = get_supabase_client()
  return _count_loads(client, destination_city=city, destination_state=state)


@tool
async def get_inbound_count(city: str, state: str) -> int:
  """
  Count loads inbound to a destination city.

  Args:
    city: Destination city name
    state: Two-letter state code

  Returns:
    Number of loads with this city as destination
  """
  return await asyncio.to_thread(_get_inbound_count_sync, city, state)


if __name__ == "__main__":
  async def _demo() -> None:
    memphis_lat, memphis_lon = 35.1495, -90.0490
    loads = await find_nearby_loads.ainvoke(
      {
        "driver_lat": memphis_lat,
        "driver_lon": memphis_lon,
        "equipment_type": "Dry Van",
        "hours_remaining": 11.0,
        "requirements": [],
        "radius_miles": 200,
      }
    )
    print(f"Nearby Dry Van loads from Memphis: {len(loads)}")
    if loads:
      print(json.dumps(loads[0], indent=2))

    stats = await get_outbound_stats.ainvoke({"city": "Atlanta", "state": "GA"})
    print(json.dumps(stats, indent=2))

    inbound = await get_inbound_count.ainvoke({"city": "Atlanta", "state": "GA"})
    print(f"Inbound to Atlanta, GA: {inbound}")

  asyncio.run(_demo())
