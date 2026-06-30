"""Parse synthetic load text files into structured load records."""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from geopy.exc import GeocoderServiceError, GeocoderTimedOut
from geopy.extra.rate_limiter import RateLimiter
from geopy.geocoders import Nominatim

logger = logging.getLogger(__name__)

BATCH_SIZE = 500
PROGRESS_INTERVAL = 1000

LOAD_SCHEMA_FIELDS = (
    "id",
    "origin_city",
    "origin_state",
    "origin_zip",
    "origin_lat",
    "origin_lon",
    "destination_city",
    "destination_state",
    "destination_zip",
    "dest_lat",
    "dest_lon",
    "pickup_from",
    "pickup_to",
    "delivery_from",
    "delivery_to",
    "equipment",
    "commodity",
    "weight_lbs",
    "miles",
    "rate",
    "rate_per_mile",
    "requirements",
)

_FORMAT1_ID = re.compile(r"^LOAD\s+(L-\d+)", re.IGNORECASE)
_FORMAT2_ID = re.compile(r"^===\s*Load Ref\s+(L-\d+)\s*===", re.IGNORECASE)
_FORMAT3_ID = re.compile(r"^(L-\d+)\s*\|", re.IGNORECASE)

_FORMAT1_LOCATION = re.compile(
    r"^(?:Origin|Destination)\.*:\s*"
    r"(?P<city>[^,]+),\s*(?P<state>[A-Z]{2})\s+(?P<zip>\d{5})"
    r"\s*\(\s*(?P<lat>-?\d+(?:\.\d+)?)\s*,\s*(?P<lon>-?\d+(?:\.\d+)?)\s*\)",
    re.IGNORECASE,
)
_FORMAT1_PICKUP = re.compile(
    r"^Pickup\.*:\s*(?P<from>.+?)\s+to\s+(?P<to>.+)$",
    re.IGNORECASE,
)
_FORMAT1_DELIVERY = re.compile(
    r"^Delivery\.*:\s*(?P<from>.+?)\s+to\s+(?P<to>.+)$",
    re.IGNORECASE,
)
_FORMAT1_EQUIPMENT = re.compile(r"^Equipment\.*:\s*(.+)$", re.IGNORECASE)
_FORMAT1_COMMODITY = re.compile(r"^Commodity\.*:\s*(.+)$", re.IGNORECASE)
_FORMAT1_MILES = re.compile(r"^Miles\.*:\s*([\d,]+)", re.IGNORECASE)
_FORMAT1_RATE = re.compile(
    r"^Rate\.*:\s*\$([\d,]+)\s*\(\$([\d.]+)/mi\)",
    re.IGNORECASE,
)
_FORMAT1_REQUIREMENTS = re.compile(r"^Requirements:\s*(.+)$", re.IGNORECASE)

_DATETIME = r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}"

_FORMAT2_PU = re.compile(
    rf"^PU:\s*(?P<city>[^,]+),\s*(?P<state>[A-Z]{{2}})\s+(?P<zip>\d{{5}})"
    rf"\s*\|\s*(?P<from>{_DATETIME})\s*-\s*(?P<to>{_DATETIME})$",
    re.IGNORECASE,
)
_FORMAT2_DEL = re.compile(
    rf"^DEL:\s*(?P<city>[^,]+),\s*(?P<state>[A-Z]{{2}})\s+(?P<zip>\d{{5}})"
    rf"\s*\|\s*(?P<from>{_DATETIME})\s*-\s*(?P<to>{_DATETIME})$",
    re.IGNORECASE,
)
_FORMAT2_EQUIP = re.compile(
    r"^Equip\s+(?P<equipment>[^;]+);\s*(?P<miles>[\d,]+)\s*mi;\s*"
    r"(?P<weight>[\d,]+)#\s*(?P<commodity>.+)$",
    re.IGNORECASE,
)
_FORMAT2_PAY = re.compile(
    r"^Pay\s+\$([\d,]+)\s*@\s*\$([\d.]+)/mile$",
    re.IGNORECASE,
)
_FORMAT2_NOTES = re.compile(r"^Notes:\s*(.+)$", re.IGNORECASE)

_FORMAT3_HEADER = re.compile(
    r"^(?P<id>L-\d+)\s*\|\s*"
    r"(?P<origin_city>[^,]+),(?P<origin_state>[A-Z]{2})\s*->\s*"
    r"(?P<dest_city>[^,]+),(?P<dest_state>[A-Z]{2})\s*$",
    re.IGNORECASE,
)
_FORMAT3_TIMES = re.compile(
    r"^\s*pu\s+(?P<pu>.+?)\s+del\s+(?P<del>.+?)\s*$",
    re.IGNORECASE,
)
_FORMAT3_DETAILS = re.compile(
    r"^\s*(?P<equipment>.+?)\s+(?P<miles>[\d,]+)mi\s+"
    r"wt\s+(?P<weight>[\d,]+)\s+comm=(?P<commodity>.+?)\s*$",
    re.IGNORECASE,
)
_FORMAT3_RATE = re.compile(
    r"^\s*rate\s+\$([\d,]+)\s+rpm\s+([\d.]+)\s+req\[(?P<req>[^\]]+)\]\s*$",
    re.IGNORECASE,
)


def _empty_load() -> dict[str, Any]:
  return {field: None for field in LOAD_SCHEMA_FIELDS}


def _to_int(value: str | int | float | None) -> int | None:
  if value is None:
    return None
  if isinstance(value, (int, float)):
    return int(value)
  cleaned = str(value).replace(",", "").strip()
  if not cleaned:
    return None
  return int(float(cleaned))


def _to_float(value: str | int | float | None) -> float | None:
  if value is None:
    return None
  if isinstance(value, (int, float)):
    return float(value)
  cleaned = str(value).replace(",", "").strip()
  if not cleaned:
    return None
  return float(cleaned)


def _normalize_equipment(value: str | None) -> str | None:
  if value is None:
    return None
  equipment = " ".join(value.split())
  known = {
    "dry van": "Dry Van",
    "reefer": "Reefer",
    "flatbed": "Flatbed",
    "step deck": "Step Deck",
  }
  return known.get(equipment.lower(), equipment)


def _split_commodity_weight(raw: str) -> tuple[str | None, int | None]:
  if "/" not in raw:
    return raw.strip(), None
  commodity, weight_part = raw.rsplit("/", 1)
  weight_match = re.search(r"([\d,]+)", weight_part)
  weight = _to_int(weight_match.group(1)) if weight_match else None
  return commodity.strip(), weight


def _parse_dt(value: str | None) -> datetime | None:
  if not value:
    return None
  try:
    return datetime.fromisoformat(str(value).replace(" ", "T"))
  except ValueError:
    return None


def _max_delivery_gap_days(miles: int | None) -> float:
  if not miles or miles < 500:
    return 5.0
  if miles < 1000:
    return 7.0
  return 10.0


def _normalize_datetime_windows(load: dict[str, Any]) -> None:
  """Format 3 only sets pickup/delivery _from; mirror to _to when missing."""
  if load.get("pickup_from") and not load.get("pickup_to"):
    load["pickup_to"] = load["pickup_from"]
  if load.get("delivery_from") and not load.get("delivery_to"):
    load["delivery_to"] = load["delivery_from"]


def _delivery_window_realistic(load: dict[str, Any]) -> bool:
  pickup = _parse_dt(load.get("pickup_from"))
  delivery = _parse_dt(load.get("delivery_to") or load.get("delivery_from"))
  if not pickup or not delivery:
    return True
  gap_days = (delivery - pickup).total_seconds() / 86400
  miles = int(load.get("miles") or 0)
  return gap_days <= _max_delivery_gap_days(miles)


def _finalize_load(load: dict[str, Any]) -> dict[str, Any]:
  load["equipment"] = _normalize_equipment(load.get("equipment"))
  load["weight_lbs"] = _to_int(load.get("weight_lbs"))
  load["miles"] = _to_int(load.get("miles"))
  load["rate"] = _to_int(load.get("rate"))
  load["rate_per_mile"] = _to_float(load.get("rate_per_mile"))
  if load.get("origin_lat") is not None:
    load["origin_lat"] = _to_float(load["origin_lat"])
  if load.get("origin_lon") is not None:
    load["origin_lon"] = _to_float(load["origin_lon"])
  if load.get("dest_lat") is not None:
    load["dest_lat"] = _to_float(load["dest_lat"])
  if load.get("dest_lon") is not None:
    load["dest_lon"] = _to_float(load["dest_lon"])
  _normalize_datetime_windows(load)
  return load


def parse_format1(block: str) -> dict[str, Any] | None:
  lines = [line.strip() for line in block.splitlines() if line.strip()]
  if not lines:
    return None

  load = _empty_load()
  id_match = _FORMAT1_ID.match(lines[0])
  if not id_match:
    return None
  load["id"] = id_match.group(1)

  location_count = 0
  for line in lines[1:]:
    location_match = _FORMAT1_LOCATION.match(line)
    if location_match:
      location_count += 1
      prefix = "origin_" if location_count == 1 else "destination_"
      load[f"{prefix}city"] = location_match.group("city").strip()
      load[f"{prefix}state"] = location_match.group("state").upper()
      load[f"{prefix}zip"] = location_match.group("zip")
      if prefix == "origin_":
        load["origin_lat"] = location_match.group("lat")
        load["origin_lon"] = location_match.group("lon")
      else:
        load["dest_lat"] = location_match.group("lat")
        load["dest_lon"] = location_match.group("lon")
      continue

    pickup_match = _FORMAT1_PICKUP.match(line)
    if pickup_match:
      load["pickup_from"] = pickup_match.group("from").strip()
      load["pickup_to"] = pickup_match.group("to").strip()
      continue

    delivery_match = _FORMAT1_DELIVERY.match(line)
    if delivery_match:
      load["delivery_from"] = delivery_match.group("from").strip()
      load["delivery_to"] = delivery_match.group("to").strip()
      continue

    equipment_match = _FORMAT1_EQUIPMENT.match(line)
    if equipment_match:
      load["equipment"] = equipment_match.group(1).strip()
      continue

    commodity_match = _FORMAT1_COMMODITY.match(line)
    if commodity_match:
      commodity, weight = _split_commodity_weight(commodity_match.group(1))
      load["commodity"] = commodity
      load["weight_lbs"] = weight
      continue

    miles_match = _FORMAT1_MILES.match(line)
    if miles_match:
      load["miles"] = miles_match.group(1)
      continue

    rate_match = _FORMAT1_RATE.match(line)
    if rate_match:
      load["rate"] = rate_match.group(1)
      load["rate_per_mile"] = rate_match.group(2)
      continue

    requirements_match = _FORMAT1_REQUIREMENTS.match(line)
    if requirements_match:
      load["requirements"] = requirements_match.group(1).strip()
      continue

  if not load["id"] or not load["origin_city"] or not load["destination_city"]:
    return None

  return _finalize_load(load)


def parse_format2(block: str) -> dict[str, Any] | None:
  lines = [line.strip() for line in block.splitlines() if line.strip()]
  if not lines:
    return None

  load = _empty_load()
  id_match = _FORMAT2_ID.match(lines[0])
  if not id_match:
    return None
  load["id"] = id_match.group(1)

  for line in lines[1:]:
    pu_match = _FORMAT2_PU.match(line)
    if pu_match:
      load["origin_city"] = pu_match.group("city").strip()
      load["origin_state"] = pu_match.group("state").upper()
      load["origin_zip"] = pu_match.group("zip")
      load["pickup_from"] = pu_match.group("from").strip()
      load["pickup_to"] = pu_match.group("to").strip()
      continue

    del_match = _FORMAT2_DEL.match(line)
    if del_match:
      load["destination_city"] = del_match.group("city").strip()
      load["destination_state"] = del_match.group("state").upper()
      load["destination_zip"] = del_match.group("zip")
      load["delivery_from"] = del_match.group("from").strip()
      load["delivery_to"] = del_match.group("to").strip()
      continue

    equip_match = _FORMAT2_EQUIP.match(line)
    if equip_match:
      load["equipment"] = equip_match.group("equipment").strip()
      load["miles"] = equip_match.group("miles")
      load["weight_lbs"] = equip_match.group("weight")
      load["commodity"] = equip_match.group("commodity").strip()
      continue

    pay_match = _FORMAT2_PAY.match(line)
    if pay_match:
      load["rate"] = pay_match.group(1)
      load["rate_per_mile"] = pay_match.group(2)
      continue

    notes_match = _FORMAT2_NOTES.match(line)
    if notes_match:
      load["requirements"] = notes_match.group(1).strip()
      continue

  if not load["id"] or not load["origin_city"] or not load["destination_city"]:
    return None

  return _finalize_load(load)


def parse_format3(block: str) -> dict[str, Any] | None:
  lines = [line.strip() for line in block.splitlines() if line.strip()]
  if not lines:
    return None

  load = _empty_load()
  header_match = _FORMAT3_HEADER.match(lines[0])
  if not header_match:
    return None

  load["id"] = header_match.group("id")
  load["origin_city"] = header_match.group("origin_city").strip()
  load["origin_state"] = header_match.group("origin_state").upper()
  load["destination_city"] = header_match.group("dest_city").strip()
  load["destination_state"] = header_match.group("dest_state").upper()

  for line in lines[1:]:
    times_match = _FORMAT3_TIMES.match(line)
    if times_match:
      load["pickup_from"] = times_match.group("pu").strip()
      load["delivery_from"] = times_match.group("del").strip()
      continue

    details_match = _FORMAT3_DETAILS.match(line)
    if details_match:
      load["equipment"] = details_match.group("equipment").strip()
      load["miles"] = details_match.group("miles")
      load["weight_lbs"] = details_match.group("weight")
      load["commodity"] = details_match.group("commodity").strip()
      continue

    rate_match = _FORMAT3_RATE.match(line)
    if rate_match:
      load["rate"] = rate_match.group(1)
      load["rate_per_mile"] = rate_match.group(2)
      load["requirements"] = rate_match.group("req").strip()
      continue

  if not load["id"] or not load["origin_city"] or not load["destination_city"]:
    return None

  return _finalize_load(load)


def detect_format(block: str) -> int | None:
  first_line = block.strip().splitlines()[0].strip() if block.strip() else ""
  if _FORMAT1_ID.match(first_line):
    return 1
  if _FORMAT2_ID.match(first_line):
    return 2
  if _FORMAT3_ID.match(first_line):
    return 3
  return None


def parse_block(block: str) -> dict[str, Any] | None:
  block = block.strip()
  if not block:
    return None

  format_type = detect_format(block)
  try:
    if format_type == 1:
      return parse_format1(block)
    if format_type == 2:
      return parse_format2(block)
    if format_type == 3:
      return parse_format3(block)
  except (ValueError, TypeError, AttributeError) as exc:
    logger.warning("Failed to parse block starting with %r: %s", block[:40], exc)
    return None

  logger.warning("Unrecognized load block format: %r", block[:60])
  return None


def parse_file(path: str | Path) -> tuple[list[dict[str, Any]], int]:
  file_path = Path(path)
  text = file_path.read_text(encoding="utf-8")
  blocks = re.split(r"\n\s*\n", text.strip())

  loads: list[dict[str, Any]] = []
  skipped = 0

  for block in blocks:
    if not block.strip():
      continue
    parsed = parse_block(block)
    if parsed is None:
      skipped += 1
      continue
    if not _delivery_window_realistic(parsed):
      logger.warning(
        "Skipping %s: delivery window unrealistic (pickup=%s delivery=%s miles=%s)",
        parsed.get("id"),
        parsed.get("pickup_from"),
        parsed.get("delivery_to") or parsed.get("delivery_from"),
        parsed.get("miles"),
      )
      skipped += 1
      continue
    loads.append(parsed)

  return loads, skipped


def repo_root() -> Path:
  return Path(__file__).resolve().parents[2]


def text_data_dir() -> Path:
  return repo_root() / "data" / "raw" / "text"


def city_key(city: str | None, state: str | None) -> str | None:
  if not city or not state:
    return None
  return f"{city.strip()}, {state.strip().upper()}"


class CoordCache:
  """Reuse Format-1 coordinates; geocode remaining cities via Nominatim."""

  def __init__(self) -> None:
    self._coords: dict[str, tuple[float, float]] = {}
    geolocator = Nominatim(user_agent="milemind-load-parser")
    self._geocode = RateLimiter(geolocator.geocode, min_delay_seconds=1.1)

  def seed_from_loads(self, loads: list[dict[str, Any]]) -> None:
    for load in loads:
      origin_key = city_key(load.get("origin_city"), load.get("origin_state"))
      if origin_key and load.get("origin_lat") is not None and load.get("origin_lon") is not None:
        self._coords[origin_key] = (load["origin_lat"], load["origin_lon"])

      dest_key = city_key(load.get("destination_city"), load.get("destination_state"))
      if dest_key and load.get("dest_lat") is not None and load.get("dest_lon") is not None:
        self._coords[dest_key] = (load["dest_lat"], load["dest_lon"])

  def lookup(self, city: str | None, state: str | None) -> tuple[float, float] | None:
    key = city_key(city, state)
    if not key:
      return None
    return self._coords.get(key)

  def resolve(self, city: str | None, state: str | None, zip_code: str | None = None) -> tuple[float, float] | None:
    key = city_key(city, state)
    if not key:
      return None
    if key in self._coords:
      return self._coords[key]

    query = f"{city}, {state}, USA"
    if zip_code:
      query = f"{city}, {state} {zip_code}, USA"

    try:
      location = self._geocode(query)
    except (GeocoderTimedOut, GeocoderServiceError) as exc:
      logger.warning("Geocode failed for %s: %s", query, exc)
      return None

    if location is None:
      logger.warning("No geocode result for %s", query)
      return None

    coords = (float(location.latitude), float(location.longitude))
    self._coords[key] = coords
    return coords


def enrich_coordinates(loads: list[dict[str, Any]], cache: CoordCache) -> int:
  """Fill missing origin/destination coordinates. Returns geocoded endpoint count."""
  geocoded = 0

  for load in loads:
    if load.get("origin_lat") is None or load.get("origin_lon") is None:
      coords = cache.resolve(
        load.get("origin_city"),
        load.get("origin_state"),
        load.get("origin_zip"),
      )
      if coords:
        load["origin_lat"], load["origin_lon"] = coords
        geocoded += 1

    if load.get("dest_lat") is None or load.get("dest_lon") is None:
      coords = cache.resolve(
        load.get("destination_city"),
        load.get("destination_state"),
        load.get("destination_zip"),
      )
      if coords:
        load["dest_lat"], load["dest_lon"] = coords
        geocoded += 1

  return geocoded


def parse_all_files(text_dir: Path | None = None) -> tuple[list[dict[str, Any]], int]:
  directory = text_dir or text_data_dir()
  files = sorted(directory.glob("loads_part_*.txt"))

  all_loads: list[dict[str, Any]] = []
  total_skipped = 0
  next_progress = PROGRESS_INTERVAL

  for file_path in files:
    loads, skipped = parse_file(file_path)
    all_loads.extend(loads)
    total_skipped += skipped
    logger.info("Parsed %s: %s loads (%s skipped)", file_path.name, len(loads), skipped)

    while len(all_loads) >= next_progress:
      logger.info("Progress: %s loads parsed", next_progress)
      next_progress += PROGRESS_INTERVAL

  return all_loads, total_skipped


def get_supabase_client():
  load_dotenv(repo_root() / "backend" / ".env")
  supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
  supabase_key = os.getenv("SUPABASE_KEY")
  if not supabase_url or not supabase_key:
    raise RuntimeError("SUPABASE_URL and SUPABASE_KEY must be set in backend/.env")

  if supabase_url.endswith("/rest/v1"):
    supabase_url = supabase_url[: -len("/rest/v1")]

  from supabase import create_client

  return create_client(supabase_url, supabase_key)


def insert_loads(loads: list[dict[str, Any]], batch_size: int = BATCH_SIZE) -> int:
  client = get_supabase_client()
  inserted = 0

  try:
    for start in range(0, len(loads), batch_size):
      batch = loads[start : start + batch_size]
      client.table("loads").upsert(batch, on_conflict="id").execute()
      inserted += len(batch)
      if inserted % PROGRESS_INTERVAL == 0 or inserted == len(loads):
        logger.info("Inserted %s / %s loads", inserted, len(loads))
  except Exception as exc:
    raise RuntimeError(
      f"Supabase insert failed after {inserted} rows: {exc}. "
      "Verify SUPABASE_URL resolves and the loads table exists."
    ) from exc

  return inserted


def run_step1_preview() -> None:
  data_file = text_data_dir() / "loads_part_000.txt"
  loads, skipped = parse_file(data_file)

  print(json.dumps(loads[:5], indent=2))
  print()
  print(f"Parsed: {len(loads)}")
  print(f"Skipped: {skipped}")


def run_step2_insert(*, dry_run: bool = False) -> None:
  started = time.perf_counter()
  loads, skipped = parse_all_files()
  parsed_count = len(loads)

  cache = CoordCache()
  cache.seed_from_loads(loads)
  logger.info("Coordinate cache seeded with %s cities", len(cache._coords))

  coords_filled = enrich_coordinates(loads, cache)
  logger.info(
    "Filled coordinates for %s endpoints (%s unique cities in cache)",
    coords_filled,
    len(cache._coords),
  )

  inserted = 0
  if dry_run:
    logger.info("Dry run — skipping Supabase insert")
  else:
    inserted = insert_loads(loads)

  elapsed = time.perf_counter() - started
  print()
  print(f"Parsed: {parsed_count}")
  print(f"Inserted: {inserted}")
  print(f"Skipped: {skipped}")
  print(f"Coordinates filled: {coords_filled}")
  print(f"Unique cities cached: {len(cache._coords)}")
  print(f"Elapsed: {elapsed:.1f}s")


if __name__ == "__main__":
  logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")

  parser = argparse.ArgumentParser(description="MileMind load file parser")
  parser.add_argument(
    "--insert",
    action="store_true",
    help="Step 2: parse all 13 files, geocode, and insert into Supabase",
  )
  parser.add_argument(
    "--dry-run",
    action="store_true",
    help="Parse and geocode only; skip Supabase insert",
  )
  args = parser.parse_args()

  if args.insert or args.dry_run:
    run_step2_insert(dry_run=args.dry_run)
  else:
    run_step1_preview()
