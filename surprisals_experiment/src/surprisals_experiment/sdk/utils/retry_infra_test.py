"""Recovery uses the live completion rule and preserves failed historical artifacts."""

import json

import pytest

from .retry_infra import recovery_reason


def attempt(sample, n, record, reasons=()):
    path = sample / 'attempts' / str(n)
    path.mkdir(parents=True)
    (path / 'generation.json').write_text(json.dumps(record))
    if reasons:
        (path / 'transcripts').mkdir()
        (path / 'transcripts/session.jsonl').write_text(''.join(json.dumps({
            'type':'message', 'message':{'role':'assistant', 'stopReason':reason,
                'errorMessage':'402 in_flight_budget_exhausted' if reason == 'error' else ''}
        })+'\n' for reason in reasons))
    return path


@pytest.mark.parametrize('reason,selected', [('error',True),('aborted',True),('toolUse',True),('stop',False),('length',False)])
def test_terminal_outcome_matches_fresh_run(tmp_path, reason, selected):
    path = attempt(tmp_path, 0, {'exit_code':0}, ['error',reason])
    (path/'tests.json').write_text('{"all_passed":true}')  # Partial code may even pass.
    (path/'src').mkdir()
    (path/'src/main.py').write_text('print(0)')
    before = {p:(p.read_bytes(),p.stat().st_mtime_ns) for p in tmp_path.rglob('*') if p.is_file()}
    assert (recovery_reason(tmp_path) == 'provider') is selected
    assert before == {p:(p.read_bytes(),p.stat().st_mtime_ns) for p in before}


def test_only_latest_attempt_determines_terminal_error(tmp_path):
    attempt(tmp_path, 2, {'exit_code':0}, ['error'])
    attempt(tmp_path, 10, {'exit_code':0}, ['stop'])
    assert recovery_reason(tmp_path) is None


def test_all_timeouts_and_typed_docker_failure_are_selected(tmp_path):
    attempt(tmp_path, 0, {'timed_out':True})
    attempt(tmp_path, 1, {'timed_out':True})
    assert recovery_reason(tmp_path) == 'all_timeouts'
    attempt(tmp_path, 2, {'exit_code':-1,'failure_kind':'docker'})
    assert recovery_reason(tmp_path) == 'docker'


def test_cap_and_live_attempt_are_not_selected(tmp_path):
    attempt(tmp_path, 0, {'exit_code':0}, ['error'])
    attempt(tmp_path, 1, {'exit_code':1,'failure_kind':'work_limit','work_limit':{'limit':816}}, ['toolUse'])
    assert recovery_reason(tmp_path) is None
    (tmp_path/'attempts/2').mkdir()
    assert recovery_reason(tmp_path) is None
