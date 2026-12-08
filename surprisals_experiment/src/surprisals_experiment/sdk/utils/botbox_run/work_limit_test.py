"""A live work-limit event cancels Botbox, preserving a final failure on disk."""

import asyncio
import json

import pytest

from run_database import QuestionDatabase
import surprisals_experiment.sdk.utils.botbox_run.botbox_run as module
import surprisals_experiment.sdk.utils.t_agent as agent_module
from surprisals_experiment.sdk.utils.generate_t import generate_t, all_timed_out
from surprisals_experiment.sdk.run_test_suite import run_test_suite


@pytest.mark.parametrize("kind", ["assistant_messages", "output_tokens"])
async def test_work_limit_stops_running_container_and_fails_even_correct_code(config, monkeypatch, kind):
    setting = 'T_MAX_ASSISTANT_MESSAGES' if kind == 'assistant_messages' else 'T_MAX_OUTPUT_TOKENS'
    monkeypatch.setattr(agent_module, setting, 2)
    stopped = asyncio.Event()
    calls = 0

    class Box:
        def __init__(self, agent, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def build(self): pass
        async def run(self, command, *, mounts, output, **kwargs):
            nonlocal calls
            calls += 1
            solution = next(source for source, target, _ in mounts if target == '/solution')
            (solution / 'main.py').write_text('print(int(input()) * 2)\n')
            # The real stdout follower must interrupt this run before it returns.
            events = [{'type': 'message_end', 'message': {'role':'assistant', 'stopReason':'toolUse'}}] * 2
            if kind == 'output_tokens':
                # An incremental stdout usage update must stop a live attempt,
                # without waiting for the message or container to finish.
                events = [
                    {'type': 'message_start', 'message': {'role': 'assistant'}},
                    {'type': 'message_update', 'usage': {'output': 2, 'reasoning': 2}},
                ]
            events.insert(0, {'type': 'session'})
            (output / 'stdout.txt').write_text(''.join(json.dumps(e)+'\n' for e in events))
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()

    monkeypatch.setattr(module, 'Botbox', Box)
    async with asyncio.timeout(5):
        source = await generate_t(config, 'advice', config.output / 'sample')
    assert stopped.is_set() and calls == 1
    record = json.loads((source.parent / 'generation.json').read_text())
    assert record == {'exit_code': 1, 'failure_kind': 'work_limit', 'work_limit': {'kind':kind, 'limit':2, 'observed':2}}
    assert not all_timed_out(config.output / 'sample')
    await run_test_suite(config, [source], QuestionDatabase(config.problem_dir))
    tests = json.loads((source.parent / 'tests.json').read_text())
    assert tests['all_passed'] is False
    assert tests['failed'] == tests['total'] == 2
    assert all(case['status'] == 'work_limit' for case in tests['cases'])
