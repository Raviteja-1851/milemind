"""ATRI 2025 fleet cost calculations — pure arithmetic, no LLM."""

from __future__ import annotations

import json
from typing import Any

from langchain_core.tools import tool

# ATRI 2025 operational cost benchmarks (company fleet)
MPG = 6.5
DRIVER_WAGES_PER_MILE = 0.779
DRIVER_BENEFITS_PER_MILE = 0.197
DRIVER_PAY_PER_MILE = DRIVER_WAGES_PER_MILE + DRIVER_BENEFITS_PER_MILE
MAINTENANCE_PER_MILE = 0.198
INSURANCE_PER_MILE = 0.099
TOLLS_PER_MILE = 0.05

# ATRI 2025: national average empty miles per load cycle
# (100,000 avg annual miles * 16.7% empty / ~111 loads per year)
RETURN_DEADHEAD_MILES = 150.0


def _calculate_return_penalty_impl(market_health: float, diesel_price: float) -> float:
  # Return deadhead penalty
  # Source: ATRI 2025 Operational Costs of Trucking
  # Derivation: 100,000 avg annual miles * 16.7%
  # empty miles / 111 avg loads = ~150 empty miles
  # per load cycle nationally
  # Scales by market_health: dead markets cause
  # more empty miles, busy hubs cause fewer
  return (
    ((100.0 - market_health) / 100.0)
    * RETURN_DEADHEAD_MILES
    * (diesel_price / MPG)
  )


@tool
def calculate_return_penalty(market_health: float, diesel_price: float) -> float:
  """
  Calculate return deadhead penalty for a load destination market.

  Args:
    market_health: Destination market health score 0-100
    diesel_price: Current US diesel price per gallon

  Returns:
    Dollar penalty to subtract from net profit (ATRI 2025 formula)
  """
  return _calculate_return_penalty_impl(market_health, diesel_price)


def _calculate_net_profit_impl(
  rate: float,
  deadhead_fuel: float,
  loaded_fuel: float,
  driver_pay: float,
  maintenance: float,
  insurance: float,
  tolls: float,
  return_deadhead_penalty: float = 0.0,
) -> float:
  return (
    rate
    - deadhead_fuel
    - loaded_fuel
    - driver_pay
    - maintenance
    - insurance
    - tolls
    - return_deadhead_penalty
  )


@tool
def calculate_net_profit(
  rate: float,
  deadhead_fuel: float,
  loaded_fuel: float,
  driver_pay: float,
  maintenance: float,
  insurance: float,
  tolls: float,
  return_deadhead_penalty: float = 0.0,
) -> float:
  """
  Calculate true net profit after ATRI 2025 fleet operating costs.

  Args:
    rate: Gross linehaul rate for the load
    deadhead_fuel: Fuel cost for deadhead miles
    loaded_fuel: Fuel cost for loaded miles
    driver_pay: Total driver wages plus benefits
    maintenance: Repair and maintenance cost
    insurance: Insurance cost
    tolls: Toll cost
    return_deadhead_penalty: Optional return deadhead penalty (default 0)

  Returns:
    Net profit in dollars
  """
  return _calculate_net_profit_impl(
    rate,
    deadhead_fuel,
    loaded_fuel,
    driver_pay,
    maintenance,
    insurance,
    tolls,
    return_deadhead_penalty,
  )


def _calculate_all_costs_impl(
  load: dict[str, Any],
  diesel_price: float,
  *,
  return_deadhead_penalty: float = 0.0,
) -> dict[str, Any]:
  deadhead_miles = float(load.get("deadhead_miles") or 0.0)
  loaded_miles = float(load.get("miles") or 0.0)
  total_miles = deadhead_miles + loaded_miles
  rate = float(load.get("rate") or 0.0)

  deadhead_fuel = (deadhead_miles / MPG) * diesel_price
  loaded_fuel = (loaded_miles / MPG) * diesel_price
  driver_wages = total_miles * DRIVER_WAGES_PER_MILE
  driver_benefits = total_miles * DRIVER_BENEFITS_PER_MILE
  driver_pay = driver_wages + driver_benefits
  maintenance = total_miles * MAINTENANCE_PER_MILE
  insurance = total_miles * INSURANCE_PER_MILE
  tolls = total_miles * TOLLS_PER_MILE

  net_profit = _calculate_net_profit_impl(
    rate,
    deadhead_fuel=deadhead_fuel,
    loaded_fuel=loaded_fuel,
    driver_pay=driver_pay,
    maintenance=maintenance,
    insurance=insurance,
    tolls=tolls,
    return_deadhead_penalty=return_deadhead_penalty,
  )

  return {
    "load_id": load.get("id"),
    "rate": round(rate, 2),
    "diesel_price": round(diesel_price, 3),
    "deadhead_miles": round(deadhead_miles, 2),
    "loaded_miles": round(loaded_miles, 2),
    "total_miles": round(total_miles, 2),
    "deadhead_fuel": round(deadhead_fuel, 2),
    "loaded_fuel": round(loaded_fuel, 2),
    "driver_wages": round(driver_wages, 2),
    "driver_benefits": round(driver_benefits, 2),
    "driver_pay": round(driver_pay, 2),
    "maintenance": round(maintenance, 2),
    "insurance": round(insurance, 2),
    "tolls": round(tolls, 2),
    "return_deadhead_penalty": round(return_deadhead_penalty, 2),
    "net_profit": round(net_profit, 2),
  }


@tool
def calculate_all_costs(
  load: dict[str, Any],
  diesel_price: float,
  return_deadhead_penalty: float = 0.0,
) -> dict[str, Any]:
  """
  Calculate full ATRI 2025 per-load cost breakdown for a company fleet.

  Args:
    load: Load dict with rate, miles, deadhead_miles, and id
    diesel_price: Current US diesel price per gallon
    return_deadhead_penalty: Return deadhead penalty (use 0 in calculator step)

  Returns:
    Cost breakdown dict including net_profit and all line items
  """
  return _calculate_all_costs_impl(
    load,
    diesel_price,
    return_deadhead_penalty=return_deadhead_penalty,
  )


if __name__ == "__main__":
  sample_load = {
    "id": "L-0069231",
    "rate": 1550,
    "miles": 574,
    "deadhead_miles": 0.0,
  }
  diesel = 3.85

  breakdown = calculate_all_costs.invoke(
    {"load": sample_load, "diesel_price": diesel}
  )
  print("Preliminary breakdown (no return penalty):")
  print(json.dumps(breakdown, indent=2))

  penalty = calculate_return_penalty.invoke(
    {"market_health": 62.0, "diesel_price": diesel}
  )
  final = calculate_all_costs.invoke(
    {
      "load": sample_load,
      "diesel_price": diesel,
      "return_deadhead_penalty": penalty,
    }
  )
  print(f"\nReturn deadhead penalty (market_health=62): ${penalty:.2f}")
  print(f"Adjusted net profit: ${final['net_profit']:.2f}")
