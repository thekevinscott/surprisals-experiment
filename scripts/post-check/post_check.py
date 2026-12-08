"""Give a finished run's advice or original question to fresh T samples and test them."""

import argparse
import asyncio
import json
import signal
import sys
import traceback
from pathlib import Path

from dotenv import dotenv_values, find_dotenv
from run_database import ExperimentDatabase, QuestionDatabase

from surprisals_experiment.config import Config, T_SAMPLE_RETRIES, T_SAMPLE_TIMEOUT
from surprisals_experiment.sdk.utils.generate_t import attempt_paths, generate_t
from surprisals_experiment.sdk.utils.retry_infra import recovery_reason
from surprisals_experiment.sdk.run import Run
from surprisals_experiment.sdk.run_experiment.actions.write_result import read_progress
from surprisals_experiment.sdk.run_test_suite import run_test_suite
from surprisals_experiment.sdk.utils.write import write

ROOT = Path(__file__).resolve().parents[2]
RUNS = ROOT / "experiments" / "surprisal" / "runs"
FINAL_ADVICE = Path(__file__).with_name("final_advice.sql")
# settings.json records the problem's path on the AWS runner.
REMOTE_ROOT = "/srv/aws-runner/repo"
EX_TEMPFAIL = 75


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-run", help="Run folder name under experiments/surprisal/runs")
    parser.add_argument("--effort", choices=("off", "medium"), help="T thinking level")
    parser.add_argument("--input", choices=("advice", "question"), default="advice", help="Text given to T")
    parser.add_argument("--samples", type=int, help="Number of T samples (defaults to the source run's t_samples)")
    parser.add_argument("--folder", default="post-check", help="Advice sample folder")
    parser.add_argument("--output", type=Path, required=True, help="Directory for summary.json")
    parser.add_argument("--runs", type=Path, default=RUNS, help="Source runs directory")
    parser.add_argument("--retry-infra", "--retry-timeouts", dest="retry_timeouts", action="store_true",
                        help="Append recovery attempts for all-timeout or terminal infrastructure samples in existing summaries")
    args = parser.parse_args()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)

    if args.retry_timeouts:
        summaries = sorted(args.output.rglob("summary.json"))
        if not summaries:
            parser.error("--retry-infra requires existing summary.json files under --output")
        status = 0
        for path in summaries:
            recorded = json.loads(path.read_text())
            retry_args = argparse.Namespace(**(vars(args) | {
                "source_run": recorded["source_run"], "effort": recorded["effort"],
                "samples": len(recorded["all_passed"]), "output": path.parent,
                "input": "question" if recorded.get("input") == "question" else "advice",
            }))
            status = max(status, await check_run(retry_args, recorded))
        return status
    if args.source_run is None or args.effort is None:
        parser.error("--source-run and --effort are required unless --retry-infra is set")
    return await check_run(args)


async def check_run(args, recorded=None) -> int:
    source_run = args.runs / args.source_run
    repo = args.runs.resolve().parents[2]
    settings = json.loads((source_run / "settings.json").read_text())
    settings.pop("git_commit", None)
    problem_dir = Path(settings["problem_dir"])
    config = Config(**settings | {
        "api_key": dotenv_values(find_dotenv(usecwd=True), interpolate=False)["OPENROUTER_API_KEY"],
        "problem_dir": repo / problem_dir.relative_to(REMOTE_ROOT) if problem_dir.is_relative_to(REMOTE_ROOT) else problem_dir,
        "t_sample_retries": T_SAMPLE_RETRIES,
        "t_sample_timeout": T_SAMPLE_TIMEOUT,
        "output": source_run,
    })
    t_samples = config.t_samples if args.samples is None else args.samples
    problem = QuestionDatabase(config.problem_dir)
    if args.input == "question":
        text = await problem.question
        ts = repo / "experiments" / "post-check-baseline" / "problems" / config.problem_dir.name / args.effort / "ts"
        input_summary = {"problem_id": config.problem_dir.name, "input": "question"}
    elif recorded is not None:
        advice_id = recorded["advice"]
        text = (source_run / advice_id / "advice.txt").read_text()
        ts = source_run / advice_id / args.folder / args.effort / "ts"
        input_summary = {"advice": advice_id}
    else:
        database = ExperimentDatabase(config.output)
        result, _ = await read_progress(Run(config, database, problem, {}))
        if result["turn_id"] is None:
            print(f"{args.source_run} has no passing advice", flush=True)
            return 0
        advice, = await database.query(FINAL_ADVICE, turn_id=result["turn_id"])
        text = advice["text"]
        ts = config.output / advice["id"] / args.folder / args.effort / "ts"
        input_summary = {"advice": advice["id"]}

    def final_attempt(sample: int) -> Path | None:
        attempts = attempt_paths(ts / str(sample))
        return attempts[-1] if attempts else None

    pool = asyncio.Semaphore(config.t_pool_size)
    infrastructure_failures = set()

    async def run_sample(sample: int) -> None:
        recover = recovery_reason(ts / str(sample)) if args.retry_timeouts else None
        if args.retry_timeouts and not recover:
            print(f"sample {sample} skipped (not infrastructure)", flush=True)
            return
        attempt = final_attempt(sample)
        generation = attempt / "generation.json" if attempt else None
        record = json.loads(generation.read_text()) if generation and generation.exists() else {}
        completed = bool(record.get("work_limit")) or (
            record.get("exit_code") == 0 and not record.get("failure_kind") and not record.get("timed_out"))
        if completed and not recover and (attempt / "tests.json").exists():
            if json.loads((attempt / "tests.json").read_text()).get("all_passed") is not None:
                print(f"sample {sample} skipped", flush=True)
                return
        try:
            async with pool:
                if completed and not recover:
                    source = attempt / "src"
                else:
                    source = await generate_t(config, text, ts / str(sample), thinking=args.effort,
                                              retry_timeouts=args.retry_timeouts)
                await run_test_suite(config, [source], problem)
                print(f"sample {sample} tested", flush=True)
        except Exception:
            infrastructure_failures.add(sample)
            print(f"sample {sample} failed:\n{traceback.format_exc()}", flush=True)

    await asyncio.gather(*map(run_sample, range(t_samples)))

    def all_passed(sample: int) -> bool | None:
        if sample in infrastructure_failures:
            return None
        attempt = final_attempt(sample)
        generation = attempt / "generation.json" if attempt else None
        record = json.loads(generation.read_text()) if generation and generation.exists() else {}
        if not record.get("work_limit") and (
            record.get("exit_code") != 0 or record.get("failure_kind") in ("docker", "provider")
            or record.get("timed_out")
        ):
            return None
        tests = attempt / "tests.json" if attempt else None
        return json.loads(tests.read_text())["all_passed"] if tests and tests.exists() else None

    samples = [all_passed(sample) for sample in range(t_samples)]
    summary = {
        "source_run": args.source_run,
        **input_summary,
        "effort": args.effort,
        "all_passed": samples,
        "passed": sum(passed is True for passed in samples),
    }
    write(args.output / "summary.json", json.dumps(summary, indent=2) + "\n")
    print(summary, flush=True)
    return EX_TEMPFAIL if any(passed is None for passed in samples) else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
