"""Timeout recovery uses recorded advice and leaves every other sample alone."""

import argparse
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import post_check
import surprisals_experiment.sdk.utils.generate_t as generation
from surprisals_experiment.config import Config


@pytest.mark.parametrize('folder', ['phase2', 'post-check'])
@pytest.mark.parametrize('timeout', [False, True])
async def test_only_all_timeout_samples_are_retried(tmp_path, monkeypatch, folder, timeout):
    runs = tmp_path / 'experiments/surprisal/runs'
    run = runs / 'original'
    run.mkdir(parents=True)
    config = Config(api_key='test', problem_dir=tmp_path / 'problem', output=run,
                    u_model='u', u_thinking='high', u_provider='u', t_model='t',
                    t_provider='t', scorer_model='s')
    (run / 'settings.json').write_text(config.model_dump_json(exclude={'api_key'}))
    advice = run / 'advices/recorded'
    advice.mkdir(parents=True)
    (advice / 'advice.txt').write_text('Original advice, not the latest best.')
    ts = advice / folder / 'medium/ts'
    for sample, records in enumerate([
        [{'timed_out': True}] * 4,
        [{'exit_code': 0}],
        [{'exit_code': 0}],
        [{'timed_out': True}, {'exit_code': -1}],
    ]):
        for number, record in enumerate(records):
            attempt = ts / str(sample) / 'attempts' / str(number)
            attempt.mkdir(parents=True)
            (attempt / 'generation.json').write_text(json.dumps(record))
        if sample in (1, 2, 3):
            (attempt / 'tests.json').write_text(json.dumps({'all_passed': sample == 1}))
    old = {path: (path.read_bytes(), path.stat().st_mtime_ns) for path in ts.rglob('*.json')}
    monkeypatch.setattr(post_check, 'dotenv_values', lambda *a, **kw: {'OPENROUTER_API_KEY': 'test'})
    monkeypatch.setattr(post_check, 'find_dotenv', lambda **kw: '')
    monkeypatch.setattr(post_check, 'QuestionDatabase', lambda *a: None)
    monkeypatch.setattr(generation.asyncio, 'sleep', AsyncMock())
    prompt = AsyncMock(side_effect=TimeoutError if timeout else None,
                       return_value=SimpleNamespace(exit_code=0))
    monkeypatch.setattr(generation, 'prompt_t', prompt)

    async def test_suite(config, sources, problem):
        for source in sources:
            (source.parent / 'tests.json').write_text('{"all_passed": true}')

    monkeypatch.setattr(post_check, 'run_test_suite', test_suite)
    recorded = {'source_run': 'original', 'advice': 'advices/recorded', 'effort': 'medium',
                'all_passed': [False, True, False, None], 'passed': 1}
    args = argparse.Namespace(runs=runs, source_run='original', effort='medium', samples=4,
                              input='advice', folder=folder, output=tmp_path / 'summary', retry_timeouts=True)
    assert await post_check.check_run(args, recorded) == 75  # mixed infra sample remains unfinished
    assert prompt.await_count == (10 if timeout else 1)
    assert all(call.args[1] == 'Original advice, not the latest best.' for call in prompt.await_args_list)
    assert prompt.await_args_list[0].kwargs['logs'] == ts / '0/attempts/4'
    assert all(call.args[0].t_sample_retries == 9 and call.args[0].t_sample_timeout == 10800
               for call in prompt.await_args_list)
    assert old == {path: (path.read_bytes(), path.stat().st_mtime_ns) for path in old}
    summary = json.loads((args.output / 'summary.json').read_text())
    assert summary['all_passed'] == [None if timeout else True, True, False, None]
    assert summary['advice'] == recorded['advice']
    assert summary['passed'] == (1 if timeout else 2)


@pytest.mark.parametrize('flag', ['--retry-infra', '--retry-timeouts'])
async def test_bulk_retry_reads_each_summary_metadata(tmp_path, monkeypatch, flag):
    recorded = {'source_run': 'source', 'advice': 'advices/original', 'effort': 'off',
                'all_passed': [False] * 3, 'passed': 0}
    for cell in ('a', 'b'):
        path = tmp_path / cell
        path.mkdir()
        (path / 'summary.json').write_text(json.dumps(recorded))
    check = AsyncMock(side_effect=[75, 0])
    monkeypatch.setattr(post_check, 'check_run', check)
    monkeypatch.setattr(post_check.sys, 'argv', ['post_check.py', flag, '--folder', 'phase2',
                                              '--output', str(tmp_path)])
    assert await post_check.main() == 75
    assert check.await_count == 2
    for call in check.await_args_list:
        args, metadata = call.args
        assert metadata == recorded
        assert (args.source_run, args.effort, args.samples, args.folder) == ('source', 'off', 3, 'phase2')


async def test_cap_hit_is_false_without_retry_and_is_not_a_timeout_recovery_candidate(tmp_path, monkeypatch):
    from surprisals_experiment.sdk.utils.work_limit import TWorkLimitReached

    runs = tmp_path / 'experiments/surprisal/runs'
    run = runs / 'original'
    advice = run / 'advices/recorded'
    advice.mkdir(parents=True)
    (advice / 'advice.txt').write_text('Original advice')
    problem = tmp_path / 'problem'
    problem.mkdir()
    (problem / 'question.txt').write_text('Double the input')
    (problem / 'input_output.json').write_text('{"inputs":["3\\n"],"outputs":["6\\n"]}')
    config = Config(api_key='test', problem_dir=problem, output=run, u_model='u', u_thinking='high',
                    u_provider='u', t_model='t', t_provider='t', scorer_model='s')
    (run / 'settings.json').write_text(config.model_dump_json(exclude={'api_key'}))
    monkeypatch.setattr(post_check, 'dotenv_values', lambda *a, **kw: {'OPENROUTER_API_KEY': 'test'})
    monkeypatch.setattr(post_check, 'find_dotenv', lambda **kw: '')
    prompt = AsyncMock(side_effect=TWorkLimitReached(816, 816))
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    recorded = {'source_run':'original', 'advice':'advices/recorded', 'effort':'off',
                'all_passed':[None], 'passed':0}
    args = argparse.Namespace(runs=runs, source_run='original', effort='off', samples=1,
                              input='advice', folder='phase2', output=tmp_path / 'summary', retry_timeouts=False)
    assert await post_check.check_run(args, recorded) == 0
    assert prompt.await_count == 1
    assert json.loads((args.output / 'summary.json').read_text())['all_passed'] == [False]
    attempt = advice / 'phase2/off/ts/0/attempts/0'
    assert json.loads((attempt / 'generation.json').read_text())['work_limit']['limit'] == 816
    before = {path: path.read_bytes() for path in attempt.rglob('*') if path.is_file()}
    args.retry_timeouts = True
    assert await post_check.check_run(args, recorded) == 0
    assert prompt.await_count == 1
    assert before == {path: path.read_bytes() for path in before}


@pytest.mark.parametrize('kind', ['docker', 'provider'])
async def test_infrastructure_exhaustion_is_null_and_rerunnable(tmp_path, monkeypatch, kind):
    from surprisals_experiment.sdk.utils.infra_failure import DockerFailure, ProviderFailure

    runs = tmp_path / 'experiments/surprisal/runs'
    run = runs / 'original'
    advice = run / 'advices/recorded'
    advice.mkdir(parents=True)
    (advice / 'advice.txt').write_text('Same advice')
    config = Config(api_key='test', problem_dir=tmp_path/'problem', output=run,
                    u_model='u', u_thinking='high', u_provider='u', t_model='t',
                    t_provider='t', scorer_model='s', infra_retries=2)
    (run/'settings.json').write_text(config.model_dump_json(exclude={'api_key'}))
    monkeypatch.setattr(post_check, 'dotenv_values', lambda *a, **kw: {'OPENROUTER_API_KEY':'test'})
    monkeypatch.setattr(post_check, 'find_dotenv', lambda **kw: '')
    monkeypatch.setattr(post_check, 'QuestionDatabase', lambda *a: None)
    monkeypatch.setattr(generation.asyncio, 'sleep', AsyncMock())
    prompt = AsyncMock(side_effect=(DockerFailure if kind == 'docker' else ProviderFailure)('failed'))
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    suite = AsyncMock()
    monkeypatch.setattr(post_check, 'run_test_suite', suite)
    args = argparse.Namespace(runs=runs, source_run='original', effort='off', samples=1,
        input='advice', folder='phase2', output=tmp_path/'summary', retry_timeouts=False)
    metadata = {'advice':'advices/recorded'}
    assert await post_check.check_run(args, metadata) == 75
    assert prompt.await_count == (3 if kind == 'docker' else 10)
    suite.assert_not_awaited()
    assert json.loads((args.output/'summary.json').read_text())['all_passed'] == [None]
    old = {p:p.read_bytes() for p in (advice/'phase2').rglob('generation.json')}
    prompt.side_effect = None
    prompt.return_value = SimpleNamespace(exit_code=0)
    async def score(config, sources, problem):
        (sources[0].parent/'tests.json').write_text('{"all_passed":true}')
    suite.side_effect = score
    assert await post_check.check_run(args, metadata) == 0
    assert json.loads((args.output/'summary.json').read_text())['all_passed'] == [True]
    assert all(p.read_bytes() == content for p,content in old.items())


@pytest.mark.parametrize('timeout', [False, True])
async def test_recovery_appends_after_historical_exit_zero_provider_failure(tmp_path, monkeypatch, timeout):
    runs = tmp_path/'experiments/surprisal/runs'
    run = runs/'original'
    advice = run/'advices/recorded'
    advice.mkdir(parents=True)
    (advice/'advice.txt').write_text('Preserved advice')
    config = Config(api_key='test', problem_dir=tmp_path/'problem', output=run,
        u_model='u', u_thinking='high', u_provider='u', t_model='t', t_provider='t', scorer_model='s')
    (run/'settings.json').write_text(config.model_dump_json(exclude={'api_key'}))
    old = advice/'phase2/off/ts/0/attempts/3'
    (old/'transcripts').mkdir(parents=True)
    (old/'generation.json').write_text('{"exit_code":0}')
    (old/'tests.json').write_text('{"all_passed":false}')
    (old/'transcripts/session.jsonl').write_text('{"message":{"role":"assistant","stopReason":"error","errorMessage":"402 in_flight_budget_exhausted"}}\n')
    before = {p:(p.read_bytes(),p.stat().st_mtime_ns) for p in old.rglob('*') if p.is_file()}
    monkeypatch.setattr(post_check, 'dotenv_values', lambda *a, **kw: {'OPENROUTER_API_KEY':'test'})
    monkeypatch.setattr(post_check, 'find_dotenv', lambda **kw: '')
    monkeypatch.setattr(post_check, 'QuestionDatabase', lambda *a: None)
    monkeypatch.setattr(generation.asyncio, 'sleep', AsyncMock())
    prompt = AsyncMock(side_effect=TimeoutError if timeout else None, return_value=SimpleNamespace(exit_code=0))
    monkeypatch.setattr(generation, 'prompt_t', prompt)
    async def score(config, sources, problem):
        (sources[0].parent/'tests.json').write_text('{"all_passed":true}')
    suite = AsyncMock(side_effect=score)
    monkeypatch.setattr(post_check, 'run_test_suite', suite)
    args = argparse.Namespace(runs=runs, source_run='original', effort='off', samples=1,
        input='advice', folder='phase2', output=tmp_path/'summary', retry_timeouts=True)
    assert await post_check.check_run(args, {'advice':'advices/recorded'}) == (75 if timeout else 0)
    assert prompt.await_count == (10 if timeout else 1)
    assert prompt.await_args_list[0].kwargs['logs'] == old.parent/'4'
    assert prompt.await_args_list[0].args[1] == 'Preserved advice'
    assert json.loads((args.output/'summary.json').read_text())['all_passed'] == [None if timeout else True]
    assert before == {p:(p.read_bytes(),p.stat().st_mtime_ns) for p in before}
    assert suite.await_count == (0 if timeout else 1)
