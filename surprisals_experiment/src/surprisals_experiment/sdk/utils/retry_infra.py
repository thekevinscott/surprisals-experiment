"""Select infrastructure recovery without changing historical attempts."""

import json
from pathlib import Path

from .generate_t import all_timed_out, attempt_paths
from .infra_failure import ProviderFailure
from .t_outcome import check_finished


def recovery_reason(output: Path) -> str | None:
    attempts = attempt_paths(output)
    if not attempts or not (attempts[-1] / "generation.json").exists():
        return None  # An incomplete/live attempt has no final generation outcome yet.
    attempt = attempts[-1]
    record = json.loads((attempt / "generation.json").read_text())
    if record.get("work_limit") or record.get("failure_kind") == "work_limit":
        return None
    if all_timed_out(output):
        return "all_timeouts"
    if record.get("failure_kind") in ("docker", "provider"):
        return record["failure_kind"]
    if record.get("timed_out") or "exit_code" not in record:
        return None
    transcripts = sorted((attempt / "transcripts").rglob("*.jsonl"))
    if not transcripts:
        return None  # No historical terminal-message evidence to classify.
    if len(transcripts) != 1:
        raise ValueError(f"Expected one fresh T transcript in {attempt}, got {len(transcripts)}")
    last_assistant = None
    for line in transcripts[0].read_text().splitlines():
        if not line.strip():
            continue
        message = json.loads(line).get("message", {})
        if message.get("role") == "assistant":
            last_assistant = message
    try:
        check_finished(record["exit_code"], last_assistant)
    except ProviderFailure:
        return "provider"
    return None
