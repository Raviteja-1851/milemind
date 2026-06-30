"""SMS notifications (simulated) and APScheduler reminder jobs.

# SMS is simulated for demo purposes.
# Replace _send_sms_impl with real provider
# (Twilio, Infobip, Textbelt) for production.
"""

from __future__ import annotations

import asyncio
import sys
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.date import DateTrigger
from langchain_core.tools import tool

_scheduler: BackgroundScheduler | None = None

DATETIME_FORMATS = (
  "%Y-%m-%dT%H:%M:%S",
  "%Y-%m-%d %H:%M",
  "%Y-%m-%d %H:%M:%S",
)


def _get_supabase_client():
  sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "data"))
  from parser import get_supabase_client

  return get_supabase_client()


def _get_scheduler() -> BackgroundScheduler:
  global _scheduler
  if _scheduler is None:
    _scheduler = BackgroundScheduler()
    _scheduler.start()
  return _scheduler


def _parse_datetime(value: str | None) -> datetime | None:
  if not value:
    return None
  cleaned = value.strip()
  for fmt in DATETIME_FORMATS:
    try:
      return datetime.strptime(cleaned, fmt)
    except ValueError:
      continue
  return None


def _requirements_line(requirements: str | None) -> str:
  if not requirements or requirements.strip().lower() == "none":
    return ""
  return f"Req: {requirements}"


def _clip_sms(body: str, limit: int = 320) -> str:
  if len(body) <= limit:
    return body
  return body[: limit - 3] + "..."


def format_assignment_sms(driver_name: str, load: dict[str, Any]) -> str:
  first_name = (driver_name or "Driver").split()[0]
  load_id = load.get("id") or load.get("load_id", "?")
  requirements = _requirements_line(load.get("requirements"))
  requirements_block = f"\n{requirements}" if requirements else ""
  body = (
    f"MileMind Dispatch\n\n"
    f"{first_name}, load {load_id} assigned:\n\n"
    f"PU {load.get('origin_city')}, {load.get('origin_state')}\n"
    f"{load.get('pickup_from')}–{load.get('pickup_to')}\n\n"
    f"DEL {load.get('destination_city')}, {load.get('destination_state')}\n"
    f"{load.get('delivery_from')}–{load.get('delivery_to')}\n\n"
    f"{load.get('equipment')} | {load.get('miles')}mi | "
    f"${float(load.get('rate', 0)):,.0f}"
    f"{requirements_block}\n"
    f"Safe travels."
  )
  return _clip_sms(body)


def format_pickup_reminder_sms(load: dict[str, Any]) -> str:
  load_id = load.get("id") or load.get("load_id", "?")
  body = (
    f"MileMind: Pickup in 2hrs\n"
    f"{load.get('origin_city')}, {load.get('origin_state')}\n"
    f"{load.get('pickup_from')}–{load.get('pickup_to')}\n"
    f"Load {load_id}"
  )
  return _clip_sms(body)


def format_delivery_confirmation_sms(load: dict[str, Any]) -> str:
  load_id = load.get("id") or load.get("load_id", "?")
  body = (
    f"MileMind: At delivery?\n"
    f"{load.get('destination_city')}, {load.get('destination_state')}\n"
    f"Reply YES for {load_id}"
  )
  return _clip_sms(body)


def _safe_print(text: str) -> None:
  # Console encodings (e.g. Windows cp1252) may not support emoji; never let
  # a logging glyph crash SMS delivery.
  try:
    print(text)
  except UnicodeEncodeError:
    print(text.encode("ascii", "replace").decode("ascii"))


async def _send_sms_impl(to_phone: str, body: str) -> str:
  msg_id = f"MM{uuid.uuid4().hex[:16].upper()}"

  _safe_print(
    "\n"
    + "=" * 60
    + "\n📱 SMS SENT — MileMind Dispatch\n"
    + "=" * 60
    + f"\nTo:      {to_phone}"
    + f"\nMessage:\n{body}"
    + f"\nMsg ID:  {msg_id}\n"
    + "=" * 60
    + "\n"
  )

  return msg_id


def _save_notification_sync(
  *,
  driver_id: str | None,
  load_id: str | None,
  notification_type: str,
  message: str,
  twilio_sid: str | None,
  status: str = "sent",
) -> None:
  client = _get_supabase_client()
  client.table("notifications").insert(
    {
      "driver_id": driver_id,
      "load_id": load_id,
      "type": notification_type,
      "message": message,
      "twilio_sid": twilio_sid,
      "status": status,
    }
  ).execute()


async def _send_assignment_sms_impl(
  driver_name: str,
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
  save_to_db: bool = True,
) -> dict[str, Any]:
  body = format_assignment_sms(driver_name, load)
  sid = await _send_sms_impl(driver_phone, body)

  if save_to_db:
    await asyncio.to_thread(
      _save_notification_sync,
      driver_id=driver_id,
      load_id=load.get("id"),
      notification_type="assignment",
      message=body,
      twilio_sid=sid,
    )

  return {"sid": sid, "type": "assignment", "message": body}


@tool
async def send_assignment_sms(
  driver_name: str,
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
) -> dict[str, Any]:
  """
  Send immediate load assignment SMS to a driver (simulated provider).

  Args:
    driver_name: Driver's full name
    driver_phone: Driver mobile number in E.164 format (e.g. +19015550001)
    load: Full load dict with pickup, delivery, rate, and equipment details
    driver_id: Optional Supabase driver UUID for notification logging

  Returns:
    Dict with SMS message sid, type, and message body
  """
  return await _send_assignment_sms_impl(
    driver_name,
    driver_phone,
    load,
    driver_id=driver_id,
  )


async def _send_pickup_reminder_impl(
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
  save_to_db: bool = True,
) -> dict[str, Any]:
  body = format_pickup_reminder_sms(load)
  sid = await _send_sms_impl(driver_phone, body)

  if save_to_db:
    await asyncio.to_thread(
      _save_notification_sync,
      driver_id=driver_id,
      load_id=load.get("id"),
      notification_type="reminder",
      message=body,
      twilio_sid=sid,
    )

  return {"sid": sid, "type": "pickup_reminder", "message": body}


@tool
async def send_pickup_reminder(
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
) -> dict[str, Any]:
  """
  Send a pickup reminder SMS two hours before the pickup window.

  Args:
    driver_phone: Driver mobile number in E.164 format
    load: Load dict with origin, pickup window, and load id
    driver_id: Optional Supabase driver UUID for notification logging

  Returns:
    Dict with SMS message sid, type, and message body
  """
  return await _send_pickup_reminder_impl(driver_phone, load, driver_id=driver_id)


async def _send_delivery_confirmation_impl(
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
  save_to_db: bool = True,
) -> dict[str, Any]:
  body = format_delivery_confirmation_sms(load)
  sid = await _send_sms_impl(driver_phone, body)

  if save_to_db:
    await asyncio.to_thread(
      _save_notification_sync,
      driver_id=driver_id,
      load_id=load.get("id"),
      notification_type="confirmation",
      message=body,
      twilio_sid=sid,
    )

  return {"sid": sid, "type": "delivery_confirmation", "message": body}


@tool
async def send_delivery_confirmation(
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
) -> dict[str, Any]:
  """
  Send delivery confirmation request SMS when driver arrives at destination.

  Args:
    driver_phone: Driver mobile number in E.164 format
    load: Load dict with destination city/state and load id
    driver_id: Optional Supabase driver UUID for notification logging

  Returns:
    Dict with SMS message sid, type, and message body
  """
  return await _send_delivery_confirmation_impl(
    driver_phone,
    load,
    driver_id=driver_id,
  )


def _schedule_pickup_reminder(
  driver_id: str | None,
  driver_phone: str,
  load: dict[str, Any],
  run_at: datetime,
) -> dict[str, Any]:
  scheduler = _get_scheduler()
  load_id = load.get("id", "unknown")
  job_id = f"pickup-{load_id}"

  scheduler.add_job(
    lambda: asyncio.run(
      _send_pickup_reminder_impl(driver_phone, load, driver_id=driver_id)
    ),
    trigger=DateTrigger(run_date=run_at),
    id=job_id,
    replace_existing=True,
  )

  return {
    "type": "pickup_reminder",
    "job_id": job_id,
    "scheduled_for": run_at.isoformat(sep=" "),
    "load_id": load_id,
  }


def _schedule_delivery_confirmation(
  driver_id: str | None,
  driver_phone: str,
  load: dict[str, Any],
  run_at: datetime,
) -> dict[str, Any]:
  scheduler = _get_scheduler()
  load_id = load.get("id", "unknown")
  job_id = f"delivery-{load_id}"

  scheduler.add_job(
    lambda: asyncio.run(
      _send_delivery_confirmation_impl(driver_phone, load, driver_id=driver_id)
    ),
    trigger=DateTrigger(run_date=run_at),
    id=job_id,
    replace_existing=True,
  )

  return {
    "type": "delivery_confirmation",
    "job_id": job_id,
    "scheduled_for": run_at.isoformat(sep=" "),
    "load_id": load_id,
  }


def _schedule_reminders_impl(
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
) -> list[dict[str, Any]]:
  scheduled: list[dict[str, Any]] = []
  pickup_from = _parse_datetime(str(load.get("pickup_from") or ""))
  delivery_from = _parse_datetime(str(load.get("delivery_from") or ""))

  if pickup_from:
    reminder_at = pickup_from - timedelta(hours=2)
    if reminder_at > datetime.now():
      scheduled.append(
        _schedule_pickup_reminder(driver_id, driver_phone, load, reminder_at)
      )
    else:
      scheduled.append(
        {
          "type": "pickup_reminder",
          "status": "skipped",
          "reason": "pickup reminder time already passed",
          "load_id": load.get("id"),
        }
      )

  if delivery_from:
    if delivery_from > datetime.now():
      scheduled.append(
        _schedule_delivery_confirmation(
          driver_id, driver_phone, load, delivery_from
        )
      )
    else:
      scheduled.append(
        {
          "type": "delivery_confirmation",
          "status": "skipped",
          "reason": "delivery time already passed",
          "load_id": load.get("id"),
        }
      )

  return scheduled


@tool
def schedule_reminders(
  driver_phone: str,
  load: dict[str, Any],
  driver_id: str | None = None,
) -> list[dict[str, Any]]:
  """
  Schedule pickup reminder and delivery confirmation SMS jobs.

  Schedules pickup reminder 2 hours before pickup_from and delivery
  confirmation at delivery_from using APScheduler.

  Args:
    driver_phone: Driver mobile number in E.164 format
    load: Load dict with pickup_from and delivery_from timestamps
    driver_id: Optional Supabase driver UUID

  Returns:
    List of scheduled job details or skip reasons
  """
  return _schedule_reminders_impl(driver_phone, load, driver_id=driver_id)


def _record_assigned_load_sync(
  driver_id: str,
  load_id: str,
  *,
  gross_rate: float | None = None,
  net_profit: float | None = None,
  market_score: float | None = None,
  deadhead_miles: float | None = None,
  diesel_price: float | None = None,
  notification_sid: str | None = None,
) -> dict[str, Any]:
  client = _get_supabase_client()
  row: dict[str, Any] = {
    "load_id": load_id,
    "driver_id": driver_id,
    "status": "assigned",
    "notification_sent": bool(notification_sid),
    "notification_sid": notification_sid,
  }
  if gross_rate is not None:
    row["gross_rate"] = gross_rate
  if net_profit is not None:
    row["net_profit"] = net_profit
  if market_score is not None:
    row["market_score"] = market_score
  if deadhead_miles is not None:
    row["deadhead_miles"] = deadhead_miles
  if diesel_price is not None:
    row["diesel_price_at_assignment"] = diesel_price

  client.table("assigned_loads").insert(row).execute()

  miles = 0.0
  load_gross = float(gross_rate or 0)
  load_rows = (
    client.table("loads")
    .select("miles, rate")
    .eq("id", load_id)
    .limit(1)
    .execute()
    .data
    or []
  )
  if load_rows:
    miles = float(load_rows[0].get("miles") or 0)
    if not load_gross:
      load_gross = float(load_rows[0].get("rate") or 0)

  driver_rows = (
    client.table("drivers")
    .select("total_miles_ytd, total_revenue_ytd, total_loads_ytd")
    .eq("id", driver_id)
    .limit(1)
    .execute()
    .data
    or []
  )
  if driver_rows:
    current = driver_rows[0]
    client.table("drivers").update(
      {
        "total_miles_ytd": float(current.get("total_miles_ytd") or 0) + miles,
        "total_revenue_ytd": float(current.get("total_revenue_ytd") or 0) + load_gross,
        "total_loads_ytd": int(current.get("total_loads_ytd") or 0) + 1,
      }
    ).eq("id", driver_id).execute()

  return {"status": "recorded", **row}


@tool
async def record_assigned_load(
  driver_id: str,
  load_id: str,
  notification_sid: str,
  gross_rate: float | None = None,
  net_profit: float | None = None,
  market_score: float | None = None,
  deadhead_miles: float | None = None,
  diesel_price: float | None = None,
) -> dict[str, Any]:
  """
  Record an assigned load in Supabase with notification metadata.

  Args:
    driver_id: Supabase driver UUID
    load_id: Assigned load id (e.g. L-0069231)
    notification_sid: SMS provider SID from send_assignment_sms
    gross_rate: Load gross rate in dollars
    net_profit: True net profit after return deadhead penalty
    market_score: Destination market_health score 0-100
    deadhead_miles: Miles to pickup
    diesel_price: Diesel price per gallon at assignment

  Returns:
    Dict with recorded assignment row fields
  """
  return await asyncio.to_thread(
    _record_assigned_load_sync,
    driver_id,
    load_id,
    gross_rate=gross_rate,
    net_profit=net_profit,
    market_score=market_score,
    deadhead_miles=deadhead_miles,
    diesel_price=diesel_price,
    notification_sid=notification_sid,
  )


def _set_driver_on_load_sync(driver_id: str) -> dict[str, Any]:
  client = _get_supabase_client()
  client.table("drivers").update({"status": "on_load"}).eq("id", driver_id).execute()
  return {"driver_id": driver_id, "status": "on_load"}


@tool
async def set_driver_on_load(driver_id: str) -> dict[str, Any]:
  """
  Update driver status to on_load in Supabase after assignment.

  Args:
    driver_id: Supabase driver UUID

  Returns:
    Dict with driver_id and new status
  """
  return await asyncio.to_thread(_set_driver_on_load_sync, driver_id)


if __name__ == "__main__":
  sample_load = {
    "id": "L-0069231",
    "origin_city": "Memphis",
    "origin_state": "TN",
    "destination_city": "Greenville",
    "destination_state": "SC",
    "pickup_from": "2026-06-15 13:00",
    "pickup_to": "2026-06-15 16:00",
    "delivery_from": "2026-06-17 09:00",
    "delivery_to": "2026-06-17 12:00",
    "equipment": "Dry Van",
    "miles": 574,
    "deadhead_miles": 0,
    "rate": 1550,
    "requirements": "None",
  }

  print("Assignment SMS preview:")
  print(format_assignment_sms("James Wilson", sample_load))
  print("\nPickup reminder preview:")
  print(format_pickup_reminder_sms(sample_load))
  print("\nDelivery confirmation preview:")
  print(format_delivery_confirmation_sms(sample_load))

  reminders = schedule_reminders.invoke(
    {
      "driver_phone": "+19015550001",
      "load": sample_load,
      "driver_id": None,
    }
  )
  print("\nScheduled reminders:")
  for reminder in reminders:
    print(reminder)
