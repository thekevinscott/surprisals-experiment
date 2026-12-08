"""Bound fresh T attempts; preserve failures and retry infrastructure with backoff."""

import asyncio
import json
from pathlib import Path

from ..prompt_t import prompt_t
from .write import write
from .infra_failure import DockerFailure, ProviderFailure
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
    number = int(previous[-1].name) + 1 if previous else 0
    # A resumed unfinished sample gets a fresh bounded recovery batch. Historical
    # attempts stay on disk, including Docker records that never consume this budget.
    provider_failures = docker_failures = 0
    delay = 0
    while provider_failures <= config.t_sample_retries:
        if delay:
            if on_delta is not None:
                label = f"Docker retry {docker_failures}/{config.infra_retries}" if docker_failures else f"T attempt {provider_failures + 1}/{config.t_sample_retries + 1}"
                on_delta("retry", f"{label} in {delay}s\n")
            await asyncio.sleep(delay)
        attempt = output / "attempts" / str(number)
        attempt.mkdir(parents=True)
        number += 1
        source = attempt / "src"
        try:
            result = await prompt_t(config, advice, output=source, logs=attempt,
                                    on_delta=on_delta, thinking=thinking)
            if result.exit_code != 0:
                raise ProviderFailure(f"T infrastructure failed: exit code {result.exit_code}")
            write(attempt / "generation.json", json.dumps({"exit_code": 0}, indent=2) + "\n")
            return source
        except TWorkLimitReached as exc:
            write(attempt / "generation.json", json.dumps({
                "exit_code": 1, "failure_kind": "work_limit",
                "work_limit": {"kind": "assistant_messages", "limit": exc.limit, "observed": exc.observed},
            }, indent=2) + "\n")
            return source
        except Exception as exc:
            docker = isinstance(exc, DockerFailure)
            record = {"exit_code": -1, "failure_kind": "docker" if docker else "provider",
                      "error": str(exc)}
            if isinstance(exc, TimeoutError):
                record["timed_out"] = True
            if docker:
                docker_failures += 1
                record["docker_failure"] = docker_failures
            else:
                provider_failures += 1
                docker_failures = 0
                record["provider_attempt"] = provider_failures
            write(attempt / "generation.json", json.dumps(record, indent=2) + "\n")
            if docker_failures > config.infra_retries:
                raise RuntimeError(f"T infrastructure failed: {docker_failures} Docker failures exhausted") from exc
            if provider_failures > config.t_sample_retries:
                raise RuntimeError(f"T infrastructure failed: {provider_failures} attempts exhausted") from exc
            failures = docker_failures if docker else provider_failures
            delay = min(5 * 2 ** min(failures - 1, 4), 60)
