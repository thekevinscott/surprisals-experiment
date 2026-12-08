"""Run a command in Botbox, following stdout.txt live."""

import asyncio
from collections.abc import Callable
from pathlib import Path

from botbox import Botbox, RunResult

from .follow import follow


async def botbox_run(agent, command, *, dockerfile, mounts, workdir, output: Path,
                     on_event: Callable[[dict], None]) -> RunResult:
    async with Botbox(agent, dockerfile=dockerfile) as box:
        await box.build()
        # Eager, so a run that never yields still cancels follow inside its try, not before it starts.
        follower = asyncio.create_task(follow(output / "stdout.txt", on_event), eager_start=True)
        runner = asyncio.create_task(box.run(command, mounts=mounts, workdir=workdir, output=output))
        try:
            done, _ = await asyncio.wait((runner, follower), return_when=asyncio.FIRST_COMPLETED)
            if follower in done:
                follower.result()  # A work-limit event must stop the still-running container.
            return await runner
        finally:
            runner.cancel()
            follower.cancel()
            await asyncio.gather(runner, follower, return_exceptions=True)
            if not follower.cancelled():
                follower.result()  # Also enforce limits in events drained on exit.
