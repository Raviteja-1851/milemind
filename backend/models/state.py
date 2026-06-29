from __future__ import annotations

import operator
from typing import Annotated, Any, TypedDict


class MileMindState(TypedDict):
  company_id: str
  driver_id: str
  driver_name: str
  driver_phone: str
  driver_location: str
  driver_lat: float
  driver_lon: float
  equipment_type: str
  hours_remaining: float
  requirements: list[str]
  candidate_loads: list[dict[str, Any]]
  cost_breakdowns: list[dict[str, Any]]
  market_scores: dict[str, Any]
  ranked_loads: list[dict[str, Any]]
  top_markets: list[dict[str, Any]]
  diesel_price: float
  selected_load: dict[str, Any]
  notification_sent: bool
  notification_sid: str
  scheduled_reminders: list[dict[str, Any]]
  messages: Annotated[list[Any], operator.add]
