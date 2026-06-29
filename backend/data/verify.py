"""Cross-check broker PDF load sheets against Supabase."""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Any

import pdfplumber

# Allow running as `python backend/data/verify.py` from repo root.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from parser import get_supabase_client, repo_root

RATE_TOLERANCE = 1.0
LOAD_ID_PATTERN = re.compile(r"^L-\d+$")
SUPABASE_BATCH_SIZE = 500


def pdf_data_dir() -> Path:
  return repo_root() / "data" / "raw" / "pdf"


def parse_rate(value: str | None) -> float | None:
  if value is None:
    return None
  cleaned = str(value).replace("$", "").replace(",", "").strip()
  if not cleaned:
    return None
  try:
    return float(cleaned)
  except ValueError:
    return None


def extract_pdf_loads(pdf_dir: Path | None = None) -> dict[str, float]:
  """Extract load ID -> rate from all broker PDF tables."""
  directory = pdf_dir or pdf_data_dir()
  loads: dict[str, float] = {}

  for pdf_path in sorted(directory.glob("broker_load_sheet_*.pdf")):
    with pdfplumber.open(pdf_path) as doc:
      for page in doc.pages:
        for table in page.extract_tables() or []:
          if not table or len(table) < 2:
            continue
          header = table[0]
          if not header or header[0] != "Load ID":
            continue

          try:
            id_idx = header.index("Load ID")
            rate_idx = header.index("Rate")
          except ValueError:
            continue

          for row in table[1:]:
            if not row or len(row) <= max(id_idx, rate_idx):
              continue
            load_id = (row[id_idx] or "").strip()
            rate = parse_rate(row[rate_idx])
            if LOAD_ID_PATTERN.match(load_id) and rate is not None:
              loads[load_id] = rate

  return loads


def fetch_supabase_rates(load_ids: list[str]) -> dict[str, float | None]:
  client = get_supabase_client()
  rates: dict[str, float | None] = {}

  for start in range(0, len(load_ids), SUPABASE_BATCH_SIZE):
    batch = load_ids[start : start + SUPABASE_BATCH_SIZE]
    response = client.table("loads").select("id, rate").in_("id", batch).execute()
    for row in response.data or []:
      rates[row["id"]] = float(row["rate"]) if row.get("rate") is not None else None

  return rates


def verify(pdf_dir: Path | None = None) -> dict[str, Any]:
  pdf_loads = extract_pdf_loads(pdf_dir)
  supabase_rates = fetch_supabase_rates(list(pdf_loads.keys()))

  missing: list[str] = []
  rate_mismatches: list[dict[str, Any]] = []
  matched = 0
  accurate = 0

  for load_id, pdf_rate in pdf_loads.items():
    db_rate = supabase_rates.get(load_id)
    if db_rate is None:
      missing.append(load_id)
      continue

    matched += 1
    if abs(pdf_rate - db_rate) <= RATE_TOLERANCE:
      accurate += 1
    else:
      rate_mismatches.append(
        {"id": load_id, "pdf_rate": pdf_rate, "db_rate": db_rate}
      )

  total = len(pdf_loads)
  accuracy_pct = (accurate / total * 100) if total else 0.0

  return {
    "total_pdf_loads": total,
    "matched_in_supabase": matched,
    "missing_from_supabase": missing,
    "rate_mismatches": rate_mismatches,
    "accurate": accurate,
    "accuracy_pct": accuracy_pct,
  }


def print_report(report: dict[str, Any]) -> None:
  missing = report["missing_from_supabase"]
  mismatches = report["rate_mismatches"]
  accuracy = report["accuracy_pct"]

  print("=" * 52)
  print("MileMind PDF Verification Report")
  print("=" * 52)
  print(f"Total loads in PDFs:      {report['total_pdf_loads']}")
  print(f"Matched in Supabase:      {report['matched_in_supabase']}")
  print(f"Missing from Supabase:    {len(missing)}")
  print(f"Rate mismatches (>${RATE_TOLERANCE:.0f}):   {len(mismatches)}")
  print(f"Overall accuracy:         {accuracy:.2f}%")
  print("=" * 52)

  if missing:
    print("\nMissing load IDs (first 20):")
    for load_id in missing[:20]:
      print(f"  {load_id}")
    if len(missing) > 20:
      print(f"  ... and {len(missing) - 20} more")

  if mismatches:
    print("\nRate mismatches:")
    for item in mismatches[:20]:
      db_rate = item["db_rate"]
      db_label = f"${db_rate:,.0f}" if db_rate is not None else "N/A"
      print(f"  {item['id']}: PDF ${item['pdf_rate']:,.0f} vs DB {db_label}")
    if len(mismatches) > 20:
      print(f"  ... and {len(mismatches) - 20} more")

  if accuracy >= 95:
    print("\nPASS: Accuracy meets 95%+ target")
  else:
    print("\nFAIL: Accuracy below 95% — review parser")


if __name__ == "__main__":
  result = verify()
  print_report(result)
