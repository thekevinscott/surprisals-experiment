"""Run Botbox with separate startup and T deadlines, following stdout live."""

import asyncio
from collections.abc import Callable
from pathlib import Path

from botbox import Botbox, DockerException, RunResult

from ..infra_failure import DockerFailure
from ..work_limit import TWorkLimitReached
from .follow import follow

# Build/container startup gets its own bounded infrastructure budget.
DOCKER_START_TIMEOUT = 600


async def botbox_run(agent, command, *, dockerfile, mounts, workdir, output: Path,
                     on_event: Callable[[dict], None], timeout: float | None = None) -> RunResult:
    started = False
    deadline = asyncio.timeout(DOCKER_START_TIMEOUT)

    def receive(event):
        nonlocal started
        if not started and event.get("type") in ("session", "agent_start"):
            started = True
            # Pi is running. Setup time does not consume T's attempt clock.
            if timeout is not None and not deadline.expired():
                deadline.reschedule(asyncio.get_running_loop().time() + timeout)
        on_event(event)

    try:
        async with deadline, Botbox(agent, dockerfile=dockerfile) as box:
            # run() builds internally; an explicit build here would duplicate it.
            follower = asyncio.create_task(follow(output / "stdout.txt", receive), eager_start=True)
            runner = asyncio.create_task(box.run(command, mounts=mounts, workdir=workdir, output=output))
            try:
                done, _ = await asyncio.wait((runner, follower), return_when=asyncio.FIRST_COMPLETED)
                if follower in done:
                    follower.result()
                result = await runner
            finally:
                runner.cancel()
                follower.cancel()
                await asyncio.gather(runner, follower, return_exceptions=True)
                if not follower.cancelled():
                    follower.result()
            if timeout is not None and not started:
                raise DockerFailure("Botbox exited before Pi startup")
            if result.exit_code == -1:
                raise DockerFailure("Botbox did not return a container exit code")
            return result
    except TWorkLimitReached:
        raise
    except DockerFailure:
        raise
    except DockerException as exc:
        raise DockerFailure(str(exc)) from exc
    except Exception as exc:
        if not started:
            raise DockerFailure(f"Docker setup failed: {exc}") from exc
        raise
