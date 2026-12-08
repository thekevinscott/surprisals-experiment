"""Generate one T solution and preserve its diagnostics."""

from functools import partial

from ....run import Run
from ....sample import Sample
from ....utils.generate_t import generate_t


async def produce_code(run: Run, sample: Sample) -> None:
    config = sample.turn.config
    output = sample.t_dir
    on_delta = (
        partial(run.on_t_delta, str(output.relative_to(config.output)))
        if run.on_t_delta
        else None
    )
    await generate_t(config, sample.turn.advice.text, output, on_delta=on_delta)
