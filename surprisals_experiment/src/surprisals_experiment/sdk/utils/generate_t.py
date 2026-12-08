"""Bound fresh T attempts; preserve failures and retry infrastructure with backoff."""

import asyncio
import json
from pathlib import Path

from ..prompt_t import prompt_t
from .write import write
from .work_limit import TWorkLimitReached


def attempt_paths(output: Path) -> list[Path]:
    return sorted((output / "attempts").glob("[0-9]*"), key=lambda path: int(path.name))


def all_timed_out(output: Path) -> bool:
    attempts = attempt_paths(output)
    return bool(attempts) and all(
        (attempt / "generation.json").exists()
        and json.loads((attempt / "generation.json").read_text()).get("timed_out") is True
        for attempt in attempts
    )


async def generate_t(config, advice: str, output: Path, *, on_delta=None, thinking=None,
                     retry_timeouts: bool = False) -> Path:
    previous = attempt_paths(output)
    used = 0 if retry_timeouts else len(previous)
    number = int(previous[-1].name) + 1 if previous else 0
    error = None
    for index in range(used, config.t_sample_retries + 1):
        if index:
            delay = min(5 * 2 ** min(index - 1, 4), 60)
            if on_delta is not None:
                on_delta("retry", f"T attempt {index + 1}/{config.t_sample_retries + 1} in {delay}s\n")
            await asyncio.sleep(delay)
        attempt = output / "attempts" / str(number)
        attempt.mkdir(parents=True)
        number += 1
        source = attempt / "src"
        try:
            async with asyncio.timeout(config.t_sample_timeout):
                result = await prompt_t(config, advice, output=source, logs=attempt,
                                        on_delta=on_delta, thinking=thinking)
            write(attempt / "generation.json", json.dumps({"exit_code": result.exit_code}, indent=2) + "\n")
            if result.exit_code == -1:
                raise RuntimeError("T infrastructure failed: botbox could not obtain an exit code")
            return source
        except TWorkLimitReached as exc:
            write(attempt / "generation.json", json.dumps({
                "exit_code": 1,
                "work_limit": {"kind": "assistant_messages", "limit": exc.limit, "observed": exc.observed},
            }, indent=2) + "\n")
            return source
        except TimeoutError as exc:
            error = exc
            write(attempt / "generation.json", json.dumps({"timed_out": True}, indent=2) + "\n")
        except Exception as exc:
            error = exc
            write(attempt / "generation.json", json.dumps({"exit_code": -1, "error": str(exc)}, indent=2) + "\n")
    raise RuntimeError(f"T infrastructure failed: {config.t_sample_retries + 1} attempts exhausted") from error
