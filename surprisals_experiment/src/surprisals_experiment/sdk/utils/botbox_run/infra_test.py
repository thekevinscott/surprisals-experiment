"""Exercise setup deadlines and Pi terminal errors through the real stdout follower."""

import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

import surprisals_experiment.sdk.utils.botbox_run.botbox_run as runner
import surprisals_experiment.sdk.utils.generate_t as generation
from surprisals_experiment.sdk.utils.infra_failure import DockerFailure, ProviderFailure
from surprisals_experiment.sdk.utils.t_agent import TAgent
from surprisals_experiment.sdk.run_test_suite import run_test_suite
from run_database import QuestionDatabase


def fake_box(monkeypatch, run):
    class Box:
        def __init__(self, *args, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
    Box.run = run
    monkeypatch.setattr(runner, 'Botbox', Box)


def emit(output, *events):
    with (output / 'stdout.txt').open('a') as stream:
        stream.writelines(json.dumps(e)+'\n' for e in events)


async def test_setup_is_outside_t_clock_then_t_deadline_stops_container(tmp_path, monkeypatch):
    monkeypatch.setattr(runner, 'DOCKER_START_TIMEOUT', 2)
    started = asyncio.Event()
    stopped = asyncio.Event()
    async def run(self, command, *, output, **kwargs):
        try:
            await asyncio.sleep(.1)  # Longer than T's own allowance.
            started.set()
            emit(output, {'type': 'session'})
            await asyncio.Event().wait()
        finally:
            stopped.set()
    fake_box(monkeypatch, run)
    with pytest.raises(TimeoutError):
        await runner.botbox_run(None, '', dockerfile=None, mounts=[], workdir=None,
                                output=tmp_path, on_event=lambda e: None, timeout=.03)
    assert started.is_set() and stopped.is_set()


async def test_stalled_setup_is_docker_failure_and_cancelled(tmp_path, monkeypatch):
    monkeypatch.setattr(runner, 'DOCKER_START_TIMEOUT', .02)
    stopped = asyncio.Event()
    async def run(self, *args, **kwargs):
        try:
            await asyncio.Event().wait()
        finally:
            stopped.set()
    fake_box(monkeypatch, run)
    with pytest.raises(DockerFailure):
        await runner.botbox_run(None, '', dockerfile=None, mounts=[], workdir=None,
                                output=tmp_path, on_event=lambda e: None, timeout=1)
    assert stopped.is_set()


@pytest.mark.parametrize('recovered', [False, True])
async def test_pi_zero_exit_with_partial_source_only_scores_after_recovery(config, monkeypatch, recovered):
    config.t_sample_retries = 0
    async def run(self, command, *, output, mounts, **kwargs):
        source = next(src for src, dest, mode in mounts if dest == '/solution')
        (source / 'main.py').write_text('print(0)\n')
        messages = [{'role':'assistant', 'stopReason':'error', 'errorMessage':'402 budget exhausted'}]
        if recovered:
            messages.append({'role':'assistant', 'stopReason':'stop'})
        emit(output, {'type':'session'}, *({'type':'message_end', 'message':m} for m in messages))
        return SimpleNamespace(exit_code=0)
    fake_box(monkeypatch, run)
    sample = config.output / 'sample'
    if recovered:
        source = await generation.generate_t(config, 'advice', sample)
        await run_test_suite(config, [source], QuestionDatabase(config.problem_dir))
        assert json.loads((source.parent / 'tests.json').read_text())['all_passed'] is False
    else:
        with pytest.raises(RuntimeError, match='1 attempts exhausted'):
            await generation.generate_t(config, 'advice', sample)
        source = sample / 'attempts/0/src'
        record = json.loads((source.parent / 'generation.json').read_text())
        assert record['failure_kind'] == 'provider' and record['provider_attempt'] == 1
        with pytest.raises(ProviderFailure):
            await run_test_suite(config, [source], QuestionDatabase(config.problem_dir))
        assert not (source.parent / 'tests.json').exists()


async def test_docker_failures_do_not_consume_provider_budget(config, monkeypatch):
    config.infra_retries = 2
    config.t_sample_retries = 1
    monkeypatch.setattr(generation.asyncio, 'sleep', AsyncMock())
    prompt = AsyncMock(side_effect=[DockerFailure('build'), DockerFailure('start'),
        ProviderFailure('provider'), DockerFailure('daemon'), SimpleNamespace(exit_code=0)])
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    source = await generation.generate_t(config, 'advice', config.output)
    assert prompt.await_count == 5 and source.parent.name == '4'
    records = [json.loads((p/'generation.json').read_text()) for p in generation.attempt_paths(config.output)]
    assert [r.get('failure_kind') for r in records] == ['docker','docker','provider','docker',None]
    assert records[2]['provider_attempt'] == 1
    assert all('provider_attempt' not in records[i] for i in (0,1,3))


async def test_docker_exhaustion_unfinished_and_next_invocation_recovers(config, monkeypatch):
    config.infra_retries = 1
    monkeypatch.setattr(generation.asyncio, 'sleep', AsyncMock())
    prompt = AsyncMock(side_effect=DockerFailure('daemon'))
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    with pytest.raises(RuntimeError, match='2 Docker failures exhausted'):
        await generation.generate_t(config, 'advice', config.output)
    assert prompt.await_count == 2
    assert not list(config.output.rglob('tests.json'))
    prompt.side_effect = None
    prompt.return_value = SimpleNamespace(exit_code=0)
    assert (await generation.generate_t(config, 'advice', config.output)).parent.name == '2'
