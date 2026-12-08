"""Offline regression checks: real run SQL, substituted generation and evaluation."""

import asyncio
import json
import importlib
from unittest.mock import AsyncMock
import socket
import sys
from pathlib import Path
from types import SimpleNamespace

import list_passing_advices
import post_check
import pytest
from run_database import ExperimentDatabase

generation = importlib.import_module("surprisals_experiment.sdk.utils.generate_t")
pytestmark = pytest.mark.asyncio


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def add_turn(source, window, turn, fork, advice, score, *, samples=5, passed=True):
    window_dir = source / "windows" / str(window)
    fork_dir = window_dir / "forks" / str(fork)
    turn_dir = fork_dir / "turns" / str(turn)
    write_json(window_dir / "window.json", {})
    write_json(fork_dir / "fork.json", {})
    write_json(turn_dir / "metadata.json", {"advice": f"advices/{advice}"})
    write_json(source / "advices" / advice / "advice.json", {"score": score})
    (source / "advices" / advice / "advice.txt").write_bytes(f"{advice} advice\r\n".encode())
    for sample in range(samples):
        attempt = turn_dir / "ts" / str(sample) / "attempts" / "0"
        write_json(attempt / "generation.json", {"exit_code": 0})
        write_json(attempt / "tests.json", {"all_passed": passed, "cases": [{
            "index": 0, "stdout": "", "stderr": "", "passed": passed, "status": "ok",
        }]})


@pytest.fixture
def world(tmp_path, monkeypatch):
    source = tmp_path / "experiments/surprisal/runs/source"
    config = post_check.Config(
        api_key="offline", problem_dir=Path(post_check.REMOTE_ROOT) / "data/APPS/test/0001",
        output=source, u_model="u", u_thinking="high", u_provider="u",
        t_model="t", t_provider="t", scorer_model="scorer", t_samples=5,
    )
    settings = config.model_dump(mode="json", exclude={"api_key"}) | {"git_commit": "offline"}
    write_json(source / "settings.json", settings)
    problem = tmp_path / "data/APPS/test/0001"
    problem.mkdir(parents=True)
    (problem / "question.txt").write_text("Original question")
    add_turn(source, 0, 0, 0, "earlier", 10)
    add_turn(source, 0, 1, 0, "partial", 1, samples=4)
    add_turn(source, 0, 2, 0, "earlier", 10)
    add_turn(source, 0, 3, 0, "failed", 1, passed=False)
    add_turn(source, 0, 4, 0, "final", 5)
    add_turn(source, 0, 5, 0, "later", 9)
    other = source.with_name("other")
    write_json(other / "settings.json", settings)
    add_turn(other, 0, 0, 0, "foreign", 1)
    calls, tested = [], []
    state = {"failures": set(), "active": 0, "maximum": 0}

    def no_network(*args, **kwargs):
        raise AssertionError("Network is forbidden in these offline checks")

    async def generate(config, text, *, output, logs, thinking, on_delta=None):
        calls.append((text, logs, thinking))
        assert config.t_samples == 5
        output.mkdir()
        state["active"] += 1
        state["maximum"] = max(state["maximum"], state["active"])
        await asyncio.sleep(0)
        state["active"] -= 1
        return SimpleNamespace(exit_code=0)

    async def evaluate(config, sources, problem):
        for output in sources:
            tested.append(output)
            sample = int(output.parents[2].name)
            write_json(output.parent / "tests.json", {"all_passed": sample not in state["failures"]})

    async def invoke(*args, effort="medium"):
        output = tmp_path / "summaries" / str(len(list((tmp_path / "summaries").glob("*"))))
        argv = ["post_check.py", "--source-run", "source", "--effort", effort, "--output", str(output), *args]
        monkeypatch.setattr(sys, "argv", argv)
        try:
            code = await post_check.main()
        finally:
            asyncio.get_running_loop().remove_signal_handler(post_check.signal.SIGTERM)
        summary = output / "summary.json"
        return code, json.loads(summary.read_text()) if summary.exists() else None

    def selection(value):
        path = tmp_path / "selection.json"
        write_json(path, value)
        return str(path)

    monkeypatch.setattr(socket, "create_connection", no_network)
    monkeypatch.setattr(socket.socket, "connect", no_network)
    monkeypatch.setattr(post_check, "ROOT", tmp_path)
    monkeypatch.setattr(post_check, "RUNS", source.parent)
    monkeypatch.setattr(post_check, "dotenv_values", lambda *a, **k: {"OPENROUTER_API_KEY": "offline"})
    monkeypatch.setattr(post_check, "find_dotenv", lambda **k: "")
    monkeypatch.setattr(generation, "prompt_t", generate)
    monkeypatch.setattr(post_check, "run_test_suite", evaluate)
    monkeypatch.setattr(list_passing_advices, "RUNS", source.parent)
    return SimpleNamespace(root=tmp_path, source=source, config=config, invoke=invoke,
                           selection=selection, calls=calls, tested=tested, state=state)


async def test_running_screen_command_preserves_final_count_paths_pool_and_resume(world):
    world.state["failures"] = {18, 19}
    code, summary = await world.invoke("--samples", "20", "--folder", "screen")
    assert code == 0
    assert summary == {"source_run": "source", "advice": "advices/final", "effort": "medium",
                       "all_passed": [True] * 18 + [False] * 2, "passed": 18}
    assert len(world.calls) == 20
    assert {text for text, _, _ in world.calls} == {"final advice\r\n"}
    assert {thinking for _, _, thinking in world.calls} == {"medium"}
    assert all(logs.is_relative_to(world.source / "advices/final/screen/medium/ts") for _, logs, _ in world.calls)
    assert world.state["maximum"] == world.config.t_pool_size == 3
    assert await world.invoke("--samples", "20", "--folder", "screen") == (code, summary)
    assert len(world.calls) == len(world.tested) == 20


async def test_default_advice_path_and_sample_count_stay_the_same(world):
    code, summary = await world.invoke()
    assert code == 0 and summary["passed"] == 5 and len(world.calls) == 5
    assert all(logs.is_relative_to(world.source / "advices/final/post-check/medium/ts") for _, logs, _ in world.calls)


@pytest.mark.parametrize("resume", [False, True])
async def test_killed_generation_is_retried_without_testing_its_source(world, monkeypatch, resume):
    attempts = world.source / "advices/final/post-check/medium/ts/0/attempts"
    if resume:
        write_json(attempts / "0/generation.json", {"exit_code": 137})
        (attempts / "0/src").mkdir()
    generate = generation.prompt_t

    async def killed_then_successful(*args, **kwargs):
        result = await generate(*args, **kwargs)
        return SimpleNamespace(exit_code=137) if not resume and len(world.calls) == 1 else result

    monkeypatch.setattr(generation, "prompt_t", killed_then_successful)
    monkeypatch.setattr(generation.asyncio, "sleep", AsyncMock())
    code, summary = await world.invoke("--samples", "1")

    assert code == 0 and summary["all_passed"] == [True]
    assert len(world.calls) == (1 if resume else 2)
    assert sorted(path.name for path in attempts.iterdir()) == ["0", "1"]
    record = json.loads((attempts / "0/generation.json").read_text())
    assert record == {"exit_code": 137} if resume else record["failure_kind"] == "provider"
    assert json.loads((attempts / "1/generation.json").read_text()) == {"exit_code": 0}
    assert not (attempts / "0/tests.json").exists()
    assert world.tested == [attempts / "1/src"]


async def test_selection_uses_exact_earlier_advice_without_calling_final_selector(world, monkeypatch):
    async def no_final(*args):
        raise AssertionError("An explicit selection must not fall back to the final")

    monkeypatch.setattr(post_check, "read_progress", no_final)
    path = world.selection({"source": "advices/earlier", "other": "question"})
    code, summary = await world.invoke("--selection", path, "--samples", "20", "--folder", "screen")
    assert code == 0 and summary["advice"] == "advices/earlier"
    assert len(world.calls) == 20 and {text for text, _, _ in world.calls} == {"earlier advice\r\n"}
    assert all(logs.is_relative_to(world.source / "advices/earlier/screen/medium/ts") for _, logs, _ in world.calls)


@pytest.mark.parametrize("selection", [{}, [], {"source": None}, {"source": 4},
                                      {"source": "advices/foreign"}, {"source": "../other/advices/foreign"},
                                      {"source": "/advices/earlier"}, {"source": "advices/missing"}])
async def test_invalid_or_foreign_selection_fails_before_generation(world, selection):
    with pytest.raises(SystemExit) as error:
        await world.invoke("--selection", world.selection(selection))
    assert error.value.code == 2 and not world.calls and not world.tested


async def test_selection_rejects_unlinked_advice_and_conflicting_input(world):
    write_json(world.source / "advices/orphan/advice.json", {"score": 1})
    (world.source / "advices/orphan/advice.txt").write_text("orphan")
    with pytest.raises(SystemExit) as error:
        await world.invoke("--selection", world.selection({"source": "advices/orphan"}))
    assert error.value.code == 2
    with pytest.raises(SystemExit) as error:
        await world.invoke("--selection", world.selection({"source": "question"}), "--input", "advice")
    assert error.value.code == 2 and not world.calls


async def test_selected_advice_has_fifty_fresh_samples_per_effort(world):
    path = world.selection({"source": "advices/earlier"})
    for effort in ("off", "medium"):
        code, summary = await world.invoke("--selection", path, "--samples", "50", "--folder", "phase2", effort=effort)
        assert code == 0 and summary["all_passed"] == [True] * 50
        assert summary["advice"] == "advices/earlier" and summary["effort"] == effort
        assert all(logs.is_relative_to(world.source / f"advices/earlier/phase2/{effort}/ts")
                   and text == "earlier advice\r\n" and thinking == effort for text, logs, thinking in world.calls[-50:])
    assert len(world.calls) == 100


async def test_question_default_and_fresh_fifty_sample_folder_for_both_efforts(world):
    old = world.root / "experiments/post-check-baseline/problems/0001/off/ts"
    for sample in range(5):
        write_json(old / str(sample) / "attempts/0/tests.json", {"all_passed": True})
        write_json(old / str(sample) / "attempts/0/generation.json", {"exit_code": 0})
    before = {path: path.read_bytes() for path in old.rglob("*") if path.is_file()}
    code, summary = await world.invoke("--input", "question", effort="off")
    assert code == 0 and not world.calls
    assert summary == {"source_run": "source", "problem_id": "0001", "input": "question",
                       "effort": "off", "all_passed": [True] * 5, "passed": 5}
    for effort in ("off", "medium"):
        code, summary = await world.invoke("--input", "question", "--samples", "50", "--folder", "phase2", effort=effort)
        assert code == 0 and summary["all_passed"] == [True] * 50
        assert all(logs.is_relative_to(world.root / f"experiments/phase2-baseline/problems/0001/{effort}/ts")
                   and text == "Original question" and thinking == effort for text, logs, thinking in world.calls[-50:])
    assert len(world.calls) == 100
    assert all(path.read_bytes() == content for path, content in before.items())
    selection = world.selection({"source": "question"})
    assert await world.invoke("--selection", selection, "--samples", "50", "--folder", "phase2") == (code, summary)
    assert len(world.calls) == 100


async def test_helper_follows_only_strict_running_best_points(world):
    assert [row["advice_id"] for row in await list_passing_advices.passing_advices(world.source)] == [
        "advices/final", "advices/earlier",
    ]
    add_turn(world.source, 1, 0, 0, "unscored", None)
    add_turn(world.source, 2, 2, 0, "tie-zero", 8)
    add_turn(world.source, 2, 2, 1, "tie-one", 8)
    add_turn(world.source, 2, 12, 0, "twelfth", 8)
    add_turn(world.source, 10, 2, 0, "global-final", 2)
    add_turn(world.source, 10, 3, 0, "tied-final", 2)
    add_turn(world.source, 11, 0, 0, "after-final", 4)
    before = {path: path.read_bytes() for path in world.source.rglob("*") if path.is_file()}
    rows = await list_passing_advices.passing_advices(world.source)
    assert [row["advice_id"] for row in rows] == [
        "advices/global-final", "advices/final", "advices/earlier",
    ]
    assert [row["walkback_position"] for row in rows] == list(range(len(rows)))
    assert await list_passing_advices.advice_chain(world.source) == [
        {"hash": "earlier", "turn": 1, "score": 10},
        {"hash": "final", "turn": 5, "score": 5},
        {"hash": "global-final", "turn": 203, "score": 2},
    ]
    database = ExperimentDatabase(world.source)
    result, _ = await post_check.read_progress(SimpleNamespace(config=world.config, database=database))
    final, = await database.query(post_check.FINAL_ADVICE, turn_id=result["turn_id"])
    assert final["id"] == rows[0]["advice_id"] and result["turn_id"] == rows[0]["turn_id"]
    assert {path: path.read_bytes() for path in world.source.rglob("*") if path.is_file()} == before


async def test_chain_uses_slider_same_turn_winner_and_rejects_extra_untested_slot(world):
    add_turn(world.source, 0, 0, 1, "same-turn-loser", 11)
    add_turn(world.source, 0, 0, 2, "same-turn-winner", 9)
    add_turn(world.source, 0, 0, 3, "same-turn-tie", 9)
    add_turn(world.source, 1, 0, 0, "extra-slot", 1)
    write_json(world.source / "windows/1/forks/0/turns/0/ts/5/attempts/0/generation.json", {"exit_code": 0})
    add_turn(world.source, 1, 1, 0, "equal-to-final", 5)
    assert await list_passing_advices.advice_chain(world.source) == [
        {"hash": "same-turn-winner", "turn": 1, "score": 9},
        {"hash": "final", "turn": 5, "score": 5},
    ]


async def test_chain_matches_viewer_json_score_rendering(world):
    write_json(world.source / "advices/earlier/advice.json", {"score": 65.62852833454119})
    assert (await list_passing_advices.advice_chain(world.source))[0] == {
        "hash": "earlier", "turn": 1, "score": 65.6285283345412,
    }


async def test_helper_json_includes_empty_runs_and_uses_original_sample_count(world, monkeypatch, capsys):
    empty = world.source.with_name("empty")
    write_json(empty / "settings.json", {"t_samples": 5})
    monkeypatch.setattr(sys, "argv", ["list_passing_advices.py", "--runs", str(world.source.parent)])
    await list_passing_advices.main()
    assert json.loads(capsys.readouterr().out) == {"source": ["advices/final", "advices/earlier"],
                                                "other": ["advices/foreign"], "empty": []}
    settings = json.loads((world.source / "settings.json").read_text())
    write_json(world.source / "settings.json", settings | {"t_samples": 20})
    assert await list_passing_advices.passing_advices(world.source) == []


@pytest.mark.parametrize("exhausted", [False, True])
async def test_plain_selection_repairs_infra_and_preserves_completed_samples(world, monkeypatch, exhausted):
    """The actual Phase 2 CLI needs no recovery flag and grants a fresh ten attempts."""
    ts = world.source / 'advices/earlier/phase2/medium/ts'
    records = [
        [{'timed_out': True}] * 12,
        [{'exit_code': 0}],  # historical terminal provider error, previously false
        [{'exit_code': 0}],  # historical terminal provider error, previously true
        [{'exit_code': 0}],  # legitimate pass
        [{'exit_code': 0}],  # legitimate fail
        [{'exit_code': 1, 'failure_kind': 'work_limit',
          'work_limit': {'kind': 'output_tokens', 'limit': 217377, 'observed': 217377}}],
        [{'exit_code': -1, 'failure_kind': 'docker'}],
        [{'exit_code': -1, 'failure_kind': 'provider'}],
    ]
    for sample, attempts in enumerate(records):
        for number, record in enumerate(attempts):
            attempt = ts / str(sample) / 'attempts' / str(number)
            write_json(attempt / 'generation.json', record)
        write_json(attempt / 'tests.json', {'all_passed': sample in (2, 3)})
        if sample in (1, 2):
            transcript = attempt / 'transcripts/session.jsonl'
            transcript.parent.mkdir()
            transcript.write_text(json.dumps({'message': {'role': 'assistant',
                'stopReason': 'error', 'errorMessage': '402 in_flight_budget_exhausted'}}) + '\n')
    before = {p: (p.read_bytes(), p.stat().st_mtime_ns) for p in ts.rglob('*') if p.is_file()}
    prompt = generation.prompt_t
    attempted = []
    async def recover(config, text, **kwargs):
        assert config.t_sample_retries == 9
        attempted.append(kwargs['logs'])
        if exhausted and kwargs['logs'].parents[1].name == '0':
            raise TimeoutError('provider deadline')
        return await prompt(config, text, **kwargs)
    monkeypatch.setattr(generation, 'prompt_t', recover)
    monkeypatch.setattr(generation.asyncio, 'sleep', AsyncMock())
    code, summary = await world.invoke('--selection', world.selection({'source': 'advices/earlier'}),
                                       '--samples', '8', '--folder', 'phase2')
    assert code == (75 if exhausted else 0)
    assert summary['all_passed'] == [None if exhausted else True, True, True, True, False, False, True, True]
    assert len(attempted) == (14 if exhausted else 5)
    new_zero = sorted(int(p.name) for p in (ts/'0/attempts').iterdir() if int(p.name) >= 12)
    assert new_zero == list(range(12, 22 if exhausted else 13))
    assert all(p.read_bytes() == data and p.stat().st_mtime_ns == mtime for p, (data,mtime) in before.items())
    assert {p.parents[1].name for p in attempted} == {'0','1','2','6','7'}
