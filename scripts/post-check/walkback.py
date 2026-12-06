"""Screen the final advice, walk back through passing advice, then try the question."""

import argparse
import asyncio
import fcntl
import json
import signal
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import post_check
from list_passing_advices import advice_chain
from run_database import ExperimentDatabase, QuestionDatabase
from surprisals_experiment.sdk.utils.write import write

SAMPLES = 20
REQUIRED = 18


@asynccontextmanager
async def question_lock(ts: Path):
    """Keep both arms from generating or testing the same shared question slots."""
    ts.parent.mkdir(parents=True, exist_ok=True)
    with (ts.parent / "screen.lock").open("a") as lock:
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                await asyncio.sleep(0.1)
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)


async def walk_back(source_run: str, output: Path) -> int:
    config = post_check.load_config(source_run)
    problem = QuestionDatabase(config.problem_dir)
    database = ExperimentDatabase(config.output)
    chain = await advice_chain(config.output)
    write(output / "chain.json", json.dumps(chain, indent=2) + "\n")
    candidates = [f"advices/{point['hash']}" for point in reversed(chain)]
    summary = {"source_run": source_run, "accepted": None, "steps_back": 0, "history": []}
    write(output / "summary.json", json.dumps(summary, indent=2) + "\n")

    for steps_back, advice_id in enumerate([*candidates, "question"]):
        print(f"screening {advice_id} (steps back: {steps_back})", flush=True)
        if advice_id == "question":
            text = await problem.question
            ts = post_check.ROOT / "experiments/screen-baseline/problems" / config.problem_dir.name / "medium/ts"
            async with question_lock(ts):
                samples = await post_check.run_samples(config, problem, text, ts, effort="medium", samples=SAMPLES)
        else:
            advice, = await database.query(post_check.SELECTED_ADVICE, advice_id=advice_id)
            text = advice["text"]
            ts = config.output / advice_id / "screen/medium/ts"
            samples = await post_check.run_samples(config, problem, text, ts, effort="medium", samples=SAMPLES)

        all_passed = [sample["all_passed"] for sample in samples]
        passed = sum(result is True for result in all_passed)
        filename = f"{Path(advice_id).name}.json"
        detail = {
            "advice": advice_id,
            "text": text,
            "chars": len(text),
            "passed": passed,
            "total": SAMPLES,
            "rate": passed / SAMPLES,
            "samples": samples,
        }
        write(output / filename, json.dumps(detail, indent=2) + "\n")
        summary["steps_back"] = steps_back
        summary["history"].append({
            "advice": advice_id, "chars": len(text), "passed": passed,
            "all_passed": all_passed, "file": filename,
        })
        if None not in all_passed and passed >= REQUIRED:
            summary["accepted"] = advice_id
        write(output / "summary.json", json.dumps(summary, indent=2) + "\n")
        print(f"{advice_id}: {passed}/{SAMPLES}; accepted={summary['accepted']}", flush=True)
        if None in all_passed:
            return post_check.EX_TEMPFAIL
        if summary["accepted"] is not None:
            return 0

    return 0


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-run", required=True, help="Run folder name under experiments/surprisal/runs")
    parser.add_argument("--effort", choices=("medium",), default="medium", help="Screen T thinking level")
    parser.add_argument("--output", type=Path, required=True, help="Labnotes cell directory for results and summary.json")
    args = parser.parse_args()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)
    return await walk_back(args.source_run, args.output)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
