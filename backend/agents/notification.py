"""Notification Agent — Twilio SMS, reminders, and fleet status updates."""

from __future__ import annotations

import json
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from langchain_core.messages import HumanMessage, ToolMessage
from langgraph.prebuilt import create_react_agent

from backend.agents.llm_router import LLMRouter
from backend.models.state import MileMindState
from backend.tools import NOTIFICATION_TOOLS

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

NOTIFICATION_SYSTEM_PROMPT = """
You are MileMind's Notification Agent for a fleet management system.

A dispatcher selected a load. Notify the driver and update fleet records.

Rules:
- Drivers read SMS on the road — keep messages short and scannable (under 320 chars)
- Call tools in this exact order:
  1. send_assignment_sms — immediate Twilio SMS to driver_phone
  2. schedule_reminders — APScheduler pickup (2hrs before pickup_from)
     and delivery confirmation (at delivery_from)
  3. record_assigned_load — save to assigned_loads with notification_sid from step 1
  4. set_driver_on_load — set driver status to on_load
- Use Twilio tools for all SMS — never invent message SIDs
- Twilio errors must propagate; do not catch or retry silently
- Pass the full load dict to SMS and scheduling tools
"""

EventCallback = Callable[..., Awaitable[None] | None]


class NotificationAgentError(Exception):
  """Raised when the notification agent did not complete required tool calls."""


async def _noop_event(**_kwargs: Any) -> None:
  return None


def _parse_tool_content(content: Any) -> Any:
  if isinstance(content, str):
    return json.loads(content)
  return content


def _load_id(load: dict[str, Any]) -> str:
  return str(load.get("id") or load.get("load_id") or "")


def _prepare_load(load: dict[str, Any]) -> dict[str, Any]:
  """Normalize load fields for SMS and scheduling tools."""
  normalized = dict(load)
  load_id = _load_id(load)
  if load_id:
    normalized["id"] = load_id
  return normalized


def extract_assignment_from_agent(messages: list[Any]) -> dict[str, Any] | None:
  """Extract send_assignment_sms ToolMessage result with Twilio SID."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "send_assignment_sms":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if isinstance(content, dict) and content.get("sid"):
        return content
    except Exception:
      continue
  return None


def extract_scheduled_reminders_from_agent(messages: list[Any]) -> list[dict[str, Any]]:
  """Extract schedule_reminders ToolMessage result."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "schedule_reminders":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if isinstance(content, list):
        return content
    except Exception:
      continue
  return []


def extract_assigned_load_from_agent(messages: list[Any]) -> dict[str, Any] | None:
  """Extract record_assigned_load ToolMessage result."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "record_assigned_load":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if isinstance(content, dict) and content.get("status") == "recorded":
        return content
    except Exception:
      continue
  return None


def extract_driver_status_from_agent(messages: list[Any]) -> dict[str, Any] | None:
  """Extract set_driver_on_load ToolMessage result."""
  for msg in reversed(messages):
    if not isinstance(msg, ToolMessage):
      continue
    if msg.name and msg.name != "set_driver_on_load":
      continue
    try:
      content = _parse_tool_content(msg.content)
      if isinstance(content, dict) and content.get("status") == "on_load":
        return content
    except Exception:
      continue
  return None


async def create_notification_agent():
  """Create the Notification react agent (Featherless Qwen3-8B, Twilio + Supabase tools)."""
  llm = await LLMRouter().get_llm("fast")
  return create_react_agent(llm, NOTIFICATION_TOOLS, prompt=NOTIFICATION_SYSTEM_PROMPT)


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
    agent="notification",
    status=status,
    message=message,
    progress=progress,
    type=event_type,
    data=data or {},
  )
  if result is not None:
    await result


async def run_notification(
  state: MileMindState,
  on_event: EventCallback | None = None,
) -> dict[str, Any]:
  """Run the Notification agent — SMS and fleet updates come only from agent tool calls."""
  emit = on_event or _noop_event
  selected_load = state.get("selected_load") or {}
  if not selected_load:
    raise NotificationAgentError("No selected_load in state — dispatcher must select a load first.")

  driver_name = state.get("driver_name", "Driver")
  driver_phone = state.get("driver_phone", "")
  driver_id = state.get("driver_id", "")
  diesel_price = float(state.get("diesel_price") or 0.0)
  load = _prepare_load(selected_load)
  load_id = _load_id(load)

  if not driver_phone:
    raise NotificationAgentError("driver_phone is required in state.")
  if not driver_id:
    raise NotificationAgentError("driver_id is required in state.")
  if not load_id:
    raise NotificationAgentError("selected_load must include id or load_id.")

  await _emit(
    emit,
    status="started",
    message=f"Load selected — notifying {driver_name}...",
    progress=0,
  )

  try:
    agent = await create_notification_agent()
    load_json = json.dumps(load, indent=2, default=str)

    task = HumanMessage(
      content=(
        f"Notify driver {driver_name} ({driver_phone}) about load {load_id}.\n"
        f"Driver ID: {driver_id}\n"
        f"Diesel: ${diesel_price}/gal\n"
        "Call tools in order:\n"
        "1. send_assignment_sms\n"
        "2. schedule_reminders\n"
        "3. record_assigned_load (use sid from step 1)\n"
        "4. set_driver_on_load\n"
        f"Load details: {load_json}"
      )
    )

    await _emit(
      emit,
      status="running",
      message=f"Sending SMS to {driver_phone}...",
      progress=25,
    )

    agent_result = await agent.ainvoke({"messages": [task]})
    messages = agent_result.get("messages", [])

    assignment = extract_assignment_from_agent(messages)
    if not assignment or not assignment.get("sid"):
      raise NotificationAgentError(
        "Notification agent did not return a Twilio SID from send_assignment_sms. "
        "The agent must send assignment SMS via Twilio."
      )

    notification_sid = str(assignment["sid"])

    await _emit(
      emit,
      status="running",
      message=f"SMS delivered ✅ (SID: {notification_sid})",
      progress=50,
    )

    scheduled_reminders = extract_scheduled_reminders_from_agent(messages)
    if not scheduled_reminders:
      raise NotificationAgentError(
        "Notification agent did not return scheduled reminders from schedule_reminders. "
        "The agent must schedule pickup and delivery confirmation jobs."
      )

    for reminder in scheduled_reminders:
      reminder_type = reminder.get("type", "reminder")
      scheduled_for = reminder.get("scheduled_for")
      skip_reason = reminder.get("reason")
      if scheduled_for:
        label = (
          "Pickup reminder"
          if "pickup" in reminder_type
          else "Delivery confirmation"
        )
        await _emit(
          emit,
          status="running",
          message=f"{label} scheduled: {scheduled_for}",
          progress=65,
        )
      elif skip_reason:
        await _emit(
          emit,
          status="running",
          message=f"{reminder_type} skipped: {skip_reason}",
          progress=65,
        )

    assigned_record = extract_assigned_load_from_agent(messages)
    if not assigned_record:
      raise NotificationAgentError(
        "Notification agent did not record assigned_loads via record_assigned_load. "
        "The agent must save the assignment with notification_sid."
      )

    driver_status = extract_driver_status_from_agent(messages)
    if not driver_status:
      raise NotificationAgentError(
        "Notification agent did not update driver status via set_driver_on_load. "
        "The agent must set driver status to on_load."
      )

    await _emit(
      emit,
      status="running",
      message="Driver status → on_load",
      progress=85,
    )

    await _emit(
      emit,
      status="completed",
      message=f"Notification complete for {driver_name}",
      progress=100,
      event_type="notified",
      data={"sms_sid": notification_sid, "driver": driver_name},
    )

    return {
      "notification_sent": True,
      "notification_sid": notification_sid,
      "scheduled_reminders": scheduled_reminders,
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
