"""Infrastructure retries are bounded and preserve prior attempts."""

import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import surprisals_experiment.sdk.utils.generate_t as generation


async def test_ten_timeouts_back_off_and_remain_unfinished(config, monkeypatch, no_retry_wait):
    prompt = AsyncMock(side_effect=TimeoutError)
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    with pytest.raises(RuntimeError, match='10 attempts exhausted'):
        await generation.generate_t(config, 'same advice', config.output)
    assert prompt.await_count == 10
    assert [call.args[0] for call in no_retry_wait.await_args_list] == [5, 10, 20, 40, 60, 60, 60, 60, 60]
    assert generation.all_timed_out(config.output)
    assert len(generation.attempt_paths(config.output)) == 10
    assert all(not (path / 'tests.json').exists() for path in generation.attempt_paths(config.output))


async def test_retry_appends_after_highest_attempt_without_changing_old_files(config, monkeypatch, no_retry_wait):
    old = config.output / 'attempts/12/generation.json'
    old.parent.mkdir(parents=True)
    old.write_text('{"timed_out": true}\n')
    before = (old.read_bytes(), old.stat().st_mtime_ns)
    prompt = AsyncMock(side_effect=[RuntimeError('connection lost'), SimpleNamespace(exit_code=0)])
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    source = await generation.generate_t(config, 'recorded advice', config.output, retry_timeouts=True)
    assert source == config.output / 'attempts/14/src'
    assert (old.read_bytes(), old.stat().st_mtime_ns) == before
    assert json.loads((source.parent / 'generation.json').read_text()) == {'exit_code': 0}
    assert not generation.all_timed_out(config.output)
    assert all(call.args[1] == 'recorded advice' for call in prompt.await_args_list)


async def test_backstop_cancels_a_hanging_attempt(config, monkeypatch):
    config.t_sample_timeout = .01
    config.t_sample_retries = 0
    cancelled = False

    async def hang(*args, **kwargs):
        nonlocal cancelled
        try:
            await asyncio.Event().wait()
        finally:
            cancelled = True

    monkeypatch.setattr(generation, 'prompt_t', hang)
    with pytest.raises(RuntimeError, match='1 attempts exhausted'):
        await generation.generate_t(config, 'advice', config.output)
    assert cancelled
    assert generation.all_timed_out(config.output)


async def test_cancel_is_not_retried_or_recorded_as_timeout(config, monkeypatch):
    prompt = AsyncMock(side_effect=asyncio.CancelledError)
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    with pytest.raises(asyncio.CancelledError):
        await generation.generate_t(config, 'advice', config.output)
    assert prompt.await_count == 1
    assert not generation.all_timed_out(config.output)


async def test_resume_respects_total_budget(config, monkeypatch):
    config.t_sample_retries = 0
    old = config.output / 'attempts/0/generation.json'
    old.parent.mkdir(parents=True)
    old.write_text('{"timed_out": true}')
    prompt = AsyncMock()
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    with pytest.raises(RuntimeError, match='1 attempts exhausted'):
        await generation.generate_t(config, 'advice', config.output)
    prompt.assert_not_awaited()
