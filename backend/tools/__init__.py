from .cost_calc import (
  calculate_all_costs,
  calculate_net_profit,
  calculate_return_penalty,
)
from .load_search import (
  find_nearby_loads,
  get_inbound_count,
  get_outbound_stats,
  haversine,
)
from .market_score import (
  calculate_lane_balance,
  calculate_market_health,
  get_top_10_markets,
  rank_loads,
)
from .notifier import (
  schedule_reminders,
  send_assignment_sms,
  send_pickup_reminder,
  send_delivery_confirmation,
  record_assigned_load,
  set_driver_on_load,
)

# All agent-callable LangChain tools
AGENT_TOOLS = [
  find_nearby_loads,
  get_outbound_stats,
  get_inbound_count,
  calculate_all_costs,
  calculate_return_penalty,
  calculate_net_profit,
  calculate_lane_balance,
  calculate_market_health,
  rank_loads,
  get_top_10_markets,
  send_assignment_sms,
  send_pickup_reminder,
  send_delivery_confirmation,
  schedule_reminders,
  record_assigned_load,
  set_driver_on_load,
]

DISCOVERY_TOOLS = [find_nearby_loads, get_outbound_stats, get_inbound_count]
CALCULATOR_TOOLS = [calculate_all_costs, calculate_return_penalty, calculate_net_profit]
MARKET_TOOLS = [
  get_outbound_stats,
  get_inbound_count,
  calculate_lane_balance,
  calculate_market_health,
  rank_loads,
  get_top_10_markets,
  calculate_return_penalty,
]
NOTIFICATION_TOOLS = [
  send_assignment_sms,
  schedule_reminders,
  record_assigned_load,
  set_driver_on_load,
]

__all__ = [
  "AGENT_TOOLS",
  "DISCOVERY_TOOLS",
  "CALCULATOR_TOOLS",
  "MARKET_TOOLS",
  "NOTIFICATION_TOOLS",
  "haversine",
  "find_nearby_loads",
  "get_outbound_stats",
  "get_inbound_count",
  "calculate_all_costs",
  "calculate_return_penalty",
  "calculate_net_profit",
  "calculate_lane_balance",
  "calculate_market_health",
  "rank_loads",
  "get_top_10_markets",
  "send_assignment_sms",
  "send_pickup_reminder",
  "send_delivery_confirmation",
  "schedule_reminders",
  "record_assigned_load",
  "set_driver_on_load",
]
