"""Two-model LLM router on Featherless: fast (Qwen3-8B) and smart (Qwen3-30B)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

FEATHERLESS_KEY = os.getenv("FEATHERLESS_API_KEY")


class LLMRouter:
  """Route tasks to two Featherless models — both on the same provider."""

  def __init__(self) -> None:
    # Fast agents — cheap and reliable
    self.fast = ChatOpenAI(
      base_url="https://api.featherless.ai/v1",
      api_key=FEATHERLESS_KEY,
      model="Qwen/Qwen3-8B",
      temperature=0,
    )
    # Smart agent — better reasoning
    self.smart = ChatOpenAI(
      base_url="https://api.featherless.ai/v1",
      api_key=FEATHERLESS_KEY,
      model="Qwen/Qwen3-Coder-30B-A3B-Instruct",
      temperature=0,
    )

  async def get_llm(self, task: str = "fast") -> Any:
    """Return the smart model for task='smart', otherwise the fast model."""
    if task == "smart":
      return self.smart
    return self.fast


router = LLMRouter()
