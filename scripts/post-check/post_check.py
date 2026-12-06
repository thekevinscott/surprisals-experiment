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

from surprisals_experiment.config import Config
from surprisals_experiment.retry_policy.retried import retried
from surprisals_experiment.sdk.prompt_t import prompt_t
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
    parser.add_argument("--source-run", required=True, help="Run folder name under experiments/surprisal/runs")
    parser.add_argument("--effort", required=True, choices=("off", "medium"), help="T thinking level")
    parser.add_argument("--input", choices=("advice", "question"), default="advice", help="Text given to T")
    parser.add_argument("--samples", type=int, help="Number of T samples (defaults to the source run's t_samples)")
    parser.add_argument("--folder", default="post-check", help="Advice sample folder")
    parser.add_argument("--output", type=Path, required=True, help="Directory for summary.json")
    args = parser.parse_args()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)

    source_run = RUNS / args.source_run
    settings = json.loads((source_run / "settings.json").read_text())
    del settings["git_commit"]
    config = Config(**settings | {
        "api_key": dotenv_values(find_dotenv(usecwd=True), interpolate=False)["OPENROUTER_API_KEY"],
        "problem_dir": ROOT / Path(settings["problem_dir"]).relative_to(REMOTE_ROOT),
        "output": source_run,
    })
    t_samples = config.t_samples if args.samples is None else args.samples
    problem = QuestionDatabase(config.problem_dir)
    if args.input == "question":
        text = await problem.question
        ts = ROOT / "experiments" / "post-check-baseline" / "problems" / config.problem_dir.name / args.effort / "ts"
        input_summary = {"problem_id": config.problem_dir.name, "input": "question"}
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
        attempts = sorted((ts / str(sample) / "attempts").glob("*"), key=lambda attempt: int(attempt.name))
        return attempts[-1] if attempts else None

    async def produce_code(sample: int) -> Path | None:
        attempts = ts / str(sample) / "attempts"

        def timeouts() -> int:
            return sum(json.loads(generation.read_text()).get("timed_out", False)
                       for generation in attempts.glob("*/generation.json"))

        @retried(operation="T sample")
        async def generate() -> Path | None:
            while timeouts() <= config.t_sample_retries:
                attempts.mkdir(parents=True, exist_ok=True)
                attempt = attempts / str(len(list(attempts.iterdir())))
                attempt.mkdir()
                source = attempt / "src"
                try:
                    async with asyncio.timeout(config.t_sample_timeout):
                        t_run = await prompt_t(
                            config, text, output=source, logs=attempt, thinking=args.effort
                        )
                        write(
                            attempt / "generation.json",
                            json.dumps({"exit_code": t_run.exit_code}, indent=2) + "\n",
                        )
                        if t_run.exit_code == -1:
                            raise RuntimeError(
                                "T infrastructure failed: botbox could not obtain an exit code"
                            )
                        return source
                except TimeoutError:
                    write(attempt / "generation.json", json.dumps({"timed_out": True}, indent=2) + "\n")

        return await generate()

    pool = asyncio.Semaphore(config.t_pool_size)
    infrastructure_failures = set()

    async def run_sample(sample: int) -> None:
        attempt = final_attempt(sample)
        if attempt and (attempt / "tests.json").exists():
            print(f"sample {sample} skipped", flush=True)
            return
        try:
            async with pool:
                generation = attempt / "generation.json" if attempt else None
                if generation and generation.exists() and json.loads(generation.read_text()).get("exit_code", -1) != -1:
                    source = attempt / "src"
                else:
                    source = await produce_code(sample)
                if source is None:
                    print(f"sample {sample} timed out", flush=True)
                    return
                await run_test_suite(config, [source], problem)
                print(f"sample {sample} tested", flush=True)
        except Exception:
            infrastructure_failures.add(sample)
            print(f"sample {sample} failed:\n{traceback.format_exc()}", flush=True)

    await asyncio.gather(*map(run_sample, range(t_samples)))

    def all_passed(sample: int) -> bool | None:
        if sample in infrastructure_failures:
            return None
        tests = final_attempt(sample) / "tests.json"
        return tests.exists() and json.loads(tests.read_text())["all_passed"]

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
    return EX_TEMPFAIL if infrastructure_failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
