"""Offline walk-back checks using real candidate SQL and no network access."""

import asyncio
import json
import sys
from types import SimpleNamespace

import post_check
import pytest
import walkback
from post_check_test import world as world  # noqa: PLC0414 - expose the shared pytest fixture
from post_check_test import write_json

pytestmark = pytest.mark.asyncio


def suite_result(passed):
    return {
        "all_passed": passed, "passed": 2 if passed else 1, "total": 2,
        "cases": [{"passed": True}, {"passed": passed}],
    }


@pytest.fixture
def loop(world, monkeypatch):
    failures, infrastructure = {}, set()
    summaries = []

    async def evaluate(config, sources, problem):
        for source in sources:
            world.tested.append(source)
            sample = int(source.parents[2].name)
            advice = source.parents[6].name if "advices" in source.parts else "question"
            if (advice, sample) in infrastructure:
                raise RuntimeError("offline simulated infrastructure failure")
            write_json(source.parent / "tests.json", suite_result(sample not in failures.get(advice, set())))

    def save(path, contents):
        if path.name == "summary.json":
            summary = json.loads(contents)
            assert all((path.parent / entry["file"]).exists() for entry in summary["history"])
            summaries.append(summary)
        post_check.write(path, contents)

    async def invoke(source="source", *, output=None):
        output = output or world.root / "walkback" / source
        code = await walkback.walk_back(source, output)
        return code, json.loads((output / "summary.json").read_text())

    monkeypatch.setattr(post_check, "run_test_suite", evaluate)
    monkeypatch.setattr(walkback, "write", save)
    return SimpleNamespace(world=world, invoke=invoke, failures=failures, infrastructure=infrastructure,
                           summaries=summaries, output=world.root / "walkback/source")


def sample_dir(loop, advice, sample, attempt=0):
    if advice == "question":
        ts = loop.world.root / "experiments/screen-baseline/problems/0001/medium/ts"
    else:
        ts = loop.world.source / "advices" / advice / "screen/medium/ts"
    return ts / str(sample) / "attempts" / str(attempt)


async def test_final_passes_at_eighteen_and_writes_exact_details(loop):
    loop.failures["final"] = {18, 19}
    code, summary = await loop.invoke()
    assert code == 0
    assert summary == {
        "source_run": "source", "accepted": "advices/final", "steps_back": 0,
        "history": [{"advice": "advices/final", "chars": len("final advice\r\n"), "passed": 18,
                     "all_passed": [True] * 18 + [False] * 2, "file": "final.json"}],
    }
    detail = json.loads((loop.output / "final.json").read_text())
    assert {key: value for key, value in detail.items() if key != "samples"} == {
        "advice": "advices/final", "text": "final advice\r\n", "chars": len("final advice\r\n"),
        "passed": 18, "total": 20, "rate": 0.9,
    }
    assert detail["samples"] == [
        {"sample": sample, "attempt": 0, "all_passed": sample < 18,
         "tests_passed": 2 if sample < 18 else 1, "tests_total": 2, "cases": [True, sample < 18]}
        for sample in range(20)
    ]
    assert len(loop.world.calls) == 20 and loop.world.state["maximum"] == 3
    assert not (loop.output / "earlier.json").exists() and not (loop.output / "question.json").exists()


async def test_failed_final_steps_back_and_publishes_each_candidate(loop):
    loop.failures["final"] = {17, 18, 19}
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/earlier" and summary["steps_back"] == 1
    assert [entry["advice"] for entry in summary["history"]] == ["advices/final", "advices/earlier"]
    assert [entry["passed"] for entry in summary["history"]] == [17, 20]
    assert [len(saved["history"]) for saved in loop.summaries] == [0, 1, 2]
    assert [saved["accepted"] for saved in loop.summaries] == [None, None, "advices/earlier"]
    assert len(loop.world.calls) == 40
    assert {text for text, _, _ in loop.world.calls} == {"final advice\r\n", "earlier advice\r\n"}


async def test_chain_is_saved_before_screening_and_stale_summary_rebuilt(loop, monkeypatch):
    write_json(loop.output / "summary.json", {
        "source_run": "source", "accepted": "advices/later", "steps_back": 0,
        "history": [{"advice": "advices/later"}],
    })
    old = sample_dir(loop, "later", 0) / "tests.json"
    write_json(old, suite_result(True))
    old_bytes = old.read_bytes()
    generate = post_check.prompt_t

    async def check_chain(*args, **kwargs):
        assert json.loads((loop.output / "chain.json").read_text()) == [
            {"hash": "earlier", "turn": 1, "score": 10},
            {"hash": "final", "turn": 5, "score": 5},
        ]
        assert json.loads((loop.output / "summary.json").read_text())["accepted"] is None
        return await generate(*args, **kwargs)

    monkeypatch.setattr(post_check, "prompt_t", check_chain)
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/final"
    assert [entry["advice"] for entry in summary["history"]] == ["advices/final"]
    assert old.read_bytes() == old_bytes
    assert len(loop.world.calls) == 20


async def test_existing_twenty_screen_samples_are_reused_without_writes(loop):
    for sample in range(20):
        write_json(sample_dir(loop, "final", sample) / "tests.json", suite_result(sample < 18))
    ts = sample_dir(loop, "final", 0).parents[2]
    before = {path: path.read_bytes() for path in ts.rglob("*") if path.is_file()}
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/final"
    assert not loop.world.calls and not loop.world.tested
    assert {path: path.read_bytes() for path in ts.rglob("*") if path.is_file()} == before


async def test_partial_samples_resume_generated_and_killed_empty_attempts(loop):
    for sample in range(7):
        write_json(sample_dir(loop, "final", sample) / "tests.json", suite_result(True))
    generated = sample_dir(loop, "final", 7)
    write_json(generated / "generation.json", {"exit_code": 0})
    (generated / "src").mkdir()
    killed = sample_dir(loop, "final", 8)
    killed.mkdir(parents=True)
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/final"
    assert len(loop.world.calls) == 12 and len(loop.world.tested) == 13
    assert list(killed.iterdir()) == []
    assert (sample_dir(loop, "final", 8, 1) / "tests.json").exists()
    assert (generated / "tests.json").exists() and not generated.with_name("1").exists()
    detail = json.loads((loop.output / "final.json").read_text())
    assert detail["samples"][8]["attempt"] == 1


async def test_infrastructure_null_prevents_acceptance_at_nineteen_then_resumes(loop):
    loop.infrastructure.add(("final", 19))
    code, summary = await loop.invoke()
    assert code == 75 and summary["accepted"] is None and summary["steps_back"] == 0
    assert summary["history"][0]["passed"] == 19
    assert summary["history"][0]["all_passed"] == [True] * 19 + [None]
    assert len(summary["history"]) == 1 and not (loop.output / "earlier.json").exists()
    detail = json.loads((loop.output / "final.json").read_text())
    assert detail["samples"][19] == {
        "sample": 19, "attempt": 0, "all_passed": None, "tests_passed": None, "tests_total": None, "cases": [],
    }
    loop.infrastructure.clear()
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/final"
    assert len(loop.world.calls) == 20 and len(loop.world.tested) == 21
    assert summary["history"][0]["all_passed"] == [True] * 20


async def test_existing_null_tests_are_retested_without_generation(loop):
    for sample in range(20):
        write_json(sample_dir(loop, "final", sample) / "tests.json", suite_result(True))
    attempt = sample_dir(loop, "final", 19)
    write_json(attempt / "generation.json", {"exit_code": 0})
    (attempt / "src").mkdir()
    write_json(attempt / "tests.json", {"all_passed": None})
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/final"
    assert not loop.world.calls and len(loop.world.tested) == 1


async def test_failed_generation_preserves_empty_attempts_and_resumes_after_exit_seventy_five(loop, monkeypatch):
    generate = post_check.prompt_t
    unavailable = True
    failed = []

    async def sometimes_unavailable(config, text, *, output, logs, thinking):
        if text == "final advice\r\n" and output.parents[2].name == "0" and unavailable:
            failed.append(logs)
            raise RuntimeError("offline simulated provider outage")
        return await generate(config, text, output=output, logs=logs, thinking=thinking)

    monkeypatch.setattr(post_check, "prompt_t", sometimes_unavailable)
    monkeypatch.setitem(post_check.retried.__globals__, "DELAYS", (0, 0, 0))
    code, summary = await loop.invoke()
    assert code == 75 and summary["history"][0]["all_passed"] == [None] + [True] * 19
    assert len(failed) == 4 and all(list(attempt.iterdir()) == [] for attempt in failed)
    unavailable = False
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/final"
    assert (sample_dir(loop, "final", 0, 4) / "tests.json").exists()
    assert all(list(attempt.iterdir()) == [] for attempt in failed)
    assert len(loop.world.calls) == len(loop.world.tested) == 20


@pytest.mark.parametrize("question_passes", [True, False])
async def test_all_advices_fail_then_question_passes_or_problem_is_dropped(loop, question_passes):
    loop.failures.update(final={17, 18, 19}, earlier={17, 18, 19},
                         question={18, 19} if question_passes else {17, 18, 19})
    old = loop.world.root / "experiments/post-check-baseline/problems/0001/medium/ts"
    for sample in range(5):
        write_json(old / str(sample) / "attempts/0/tests.json", suite_result(True))
    before = {path: path.read_bytes() for path in old.rglob("*") if path.is_file()}
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == ("question" if question_passes else None)
    assert summary["steps_back"] == 2
    assert [entry["advice"] for entry in summary["history"]] == ["advices/final", "advices/earlier", "question"]
    assert summary["history"][-1]["file"] == "question.json"
    detail = json.loads((loop.output / "question.json").read_text())
    assert detail["advice"] == "question" and detail["text"] == "Original question"
    assert detail["passed"] == (18 if question_passes else 17)
    assert len(loop.world.calls) == 60
    assert {path: path.read_bytes() for path in old.rglob("*") if path.is_file()} == before
    assert all(logs.is_relative_to(sample_dir(loop, "question", 0).parents[2])
               and thinking == "medium" for text, logs, thinking in loop.world.calls if text == "Original question")


async def test_concurrent_arms_share_one_question_screen(loop, monkeypatch):
    loop.failures.update(final={17, 18, 19}, earlier={17, 18, 19}, foreign={17, 18, 19})
    generating, contended = asyncio.Event(), asyncio.Event()
    generate = post_check.prompt_t
    flock = walkback.fcntl.flock

    async def slow_question(*args, **kwargs):
        if args[1] == "Original question":
            generating.set()
            await asyncio.wait_for(contended.wait(), timeout=5)
        return await generate(*args, **kwargs)

    def observed_flock(*args):
        try:
            return flock(*args)
        except BlockingIOError:
            contended.set()
            raise

    monkeypatch.setattr(post_check, "prompt_t", slow_question)
    monkeypatch.setattr(walkback.fcntl, "flock", observed_flock)
    first = asyncio.create_task(loop.invoke())
    await asyncio.wait_for(generating.wait(), timeout=5)
    second = asyncio.create_task(loop.invoke("other"))
    results = await asyncio.wait_for(asyncio.gather(first, second), timeout=10)
    assert contended.is_set()
    assert all(code == 0 and summary["accepted"] == "question" for code, summary in results)
    question_calls = [logs for text, logs, _ in loop.world.calls if text == "Original question"]
    assert len(question_calls) == len(set(question_calls)) == 20
    question_tests = [path for path in loop.world.tested if "screen-baseline" in path.parts]
    assert len(question_tests) == 20
    assert json.loads((loop.output / "question.json").read_text()) == json.loads(
        (loop.output.parent / "other/question.json").read_text())


async def test_question_infrastructure_failure_retries_only_incomplete_sample(loop):
    loop.failures.update(final={17, 18, 19}, earlier={17, 18, 19})
    loop.infrastructure.add(("question", 0))
    code, summary = await loop.invoke()
    assert code == 75 and summary["accepted"] is None and summary["steps_back"] == 2
    assert summary["history"][-1]["all_passed"] == [None] + [True] * 19
    loop.infrastructure.clear()
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "question"
    assert len(loop.world.calls) == 60 and len(loop.world.tested) == 61


async def test_question_lock_releases_after_cancellation(loop):
    ts = sample_dir(loop, "question", 0).parents[2]
    entered = asyncio.Event()

    async def hold():
        async with walkback.question_lock(ts):
            entered.set()
            await asyncio.Future()

    task = asyncio.create_task(hold())
    await asyncio.wait_for(entered.wait(), timeout=5)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    async def reacquire():
        async with walkback.question_lock(ts):
            return True

    assert await asyncio.wait_for(reacquire(), timeout=5)


async def test_exhausted_generation_timeouts_keep_existing_failed_sample_semantics(loop):
    for sample in range(3):
        for attempt in range(4):
            write_json(sample_dir(loop, "final", sample, attempt) / "generation.json", {"timed_out": True})
    code, summary = await loop.invoke()
    assert code == 0 and summary["accepted"] == "advices/earlier"
    assert summary["history"][0]["all_passed"] == [False] * 3 + [True] * 17
    detail = json.loads((loop.output / "final.json").read_text())
    assert detail["samples"][0] == {
        "sample": 0, "attempt": 3, "all_passed": False, "tests_passed": None, "tests_total": None, "cases": [],
    }
    assert len(loop.world.calls) == 37


async def test_cli_accepts_only_medium_and_preserves_no_passing_advice_question_path(loop, monkeypatch):
    empty = loop.world.source.with_name("empty")
    write_json(empty / "settings.json", json.loads((loop.world.source / "settings.json").read_text()))
    monkeypatch.setattr(sys, "argv", ["walkback.py", "--source-run", "empty", "--effort", "medium",
                                      "--output", str(loop.output)])
    try:
        assert await walkback.main() == 0
    finally:
        asyncio.get_running_loop().remove_signal_handler(walkback.signal.SIGTERM)
    summary = json.loads((loop.output / "summary.json").read_text())
    assert summary["source_run"] == "empty" and summary["accepted"] == "question" and summary["steps_back"] == 0
    assert len(loop.world.calls) == 20
    monkeypatch.setattr(sys, "argv", ["walkback.py", "--source-run", "empty", "--effort", "off",
                                      "--output", str(loop.output)])
    with pytest.raises(SystemExit) as error:
        await walkback.main()
    assert error.value.code == 2 and len(loop.world.calls) == 20
