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
SELECTED_ADVICE = Path(__file__).with_name("selected_advice.sql")
# settings.json records the problem's path on the AWS runner.
REMOTE_ROOT = "/srv/aws-runner/repo"
EX_TEMPFAIL = 75


def load_config(source_run: str) -> Config:
    source = RUNS / source_run
    settings = json.loads((source / "settings.json").read_text())
    del settings["git_commit"]
    return Config(**settings | {
        "api_key": dotenv_values(find_dotenv(usecwd=True), interpolate=False)["OPENROUTER_API_KEY"],
        "problem_dir": ROOT / Path(settings["problem_dir"]).relative_to(REMOTE_ROOT),
        "output": source,
    })


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-run", required=True, help="Run folder name under experiments/surprisal/runs")
    parser.add_argument("--effort", required=True, choices=("off", "medium"), help="T thinking level")
    inputs = parser.add_mutually_exclusive_group()
    inputs.add_argument("--input", choices=("advice", "question"), default="advice", help="Text given to T")
    inputs.add_argument("--selection", type=Path, help='JSON mapping source run names to advice IDs or "question"')
    parser.add_argument("--samples", type=int, help="Number of T samples (defaults to the source run's t_samples)")
    parser.add_argument("--folder", default="post-check", help="Advice sample folder; question samples use <folder>-baseline")
    parser.add_argument("--output", type=Path, required=True, help="Directory for summary.json")
    args = parser.parse_args()
    selected = None
    if args.selection is not None:
        try:
            selection = json.loads(args.selection.read_text())
        except (OSError, ValueError) as error:
            parser.error(f"Cannot read selection file: {error}")
        if not isinstance(selection, dict) or args.source_run not in selection:
            parser.error(f"Selection file has no entry for {args.source_run}")
        selected = selection[args.source_run]
        if not isinstance(selected, str):
            parser.error(f"Selection for {args.source_run} must be an advice ID or 'question'")
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)

    config = load_config(args.source_run)
    t_samples = config.t_samples if args.samples is None else args.samples
    problem = QuestionDatabase(config.problem_dir)
    if args.input == "question" or selected == "question":
        text = await problem.question
        ts = ROOT / "experiments" / f"{args.folder}-baseline" / "problems" / config.problem_dir.name / args.effort / "ts"
        input_summary = {"problem_id": config.problem_dir.name, "input": "question"}
    else:
        database = ExperimentDatabase(config.output)
        if selected is None:
            result, _ = await read_progress(Run(config, database, problem, {}))
            if result["turn_id"] is None:
                print(f"{args.source_run} has no passing advice", flush=True)
                return 0
            advice, = await database.query(FINAL_ADVICE, turn_id=result["turn_id"])
        else:
            choices = await database.query(SELECTED_ADVICE, advice_id=selected)
            if not choices:
                parser.error(f"Advice {selected!r} does not belong to source run {args.source_run}")
            advice, = choices
        text = advice["text"]
        ts = config.output / advice["id"] / args.folder / args.effort / "ts"
        input_summary = {"advice": advice["id"]}

    results = await run_samples(config, problem, text, ts, effort=args.effort, samples=t_samples)
    samples = [result["all_passed"] for result in results]
    summary = {
        "source_run": args.source_run,
        **input_summary,
        "effort": args.effort,
        "all_passed": samples,
        "passed": sum(passed is True for passed in samples),
    }
    write(args.output / "summary.json", json.dumps(summary, indent=2) + "\n")
    print(summary, flush=True)
    return EX_TEMPFAIL if None in samples else 0


async def run_samples(
    config: Config, problem: QuestionDatabase, text: str, ts: Path, *, effort: str, samples: int,
) -> list[dict]:
    """Resume the existing sample slots and return their final test-level results."""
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
                previous = final_attempt(sample)
                attempt = attempts / str(int(previous.name) + 1 if previous else 0)
                attempt.mkdir()
                source = attempt / "src"
                try:
                    async with asyncio.timeout(config.t_sample_timeout):
                        t_run = await prompt_t(
                            config, text, output=source, logs=attempt, thinking=effort
                        )
                        write(
                            attempt / "generation.json",
                            json.dumps({"exit_code": t_run.exit_code}, indent=2) + "\n",
                        )
                        if t_run.exit_code != 0:
                            raise RuntimeError(
                                f"T infrastructure failed: botbox exited with code {t_run.exit_code}"
                            )
                        return source
                except TimeoutError:
                    write(attempt / "generation.json", json.dumps({"timed_out": True}, indent=2) + "\n")

        return await generate()

    pool = asyncio.Semaphore(config.t_pool_size)
    infrastructure_failures = set()

    async def run_sample(sample: int) -> None:
        attempt = final_attempt(sample)
        if (attempt and (attempt / "tests.json").exists()
                and json.loads((attempt / "tests.json").read_text())["all_passed"] is not None):
            print(f"sample {sample} skipped", flush=True)
            return
        try:
            async with pool:
                generation = attempt / "generation.json" if attempt else None
                if generation and generation.exists() and json.loads(generation.read_text()).get("exit_code", -1) == 0:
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

    await asyncio.gather(*map(run_sample, range(samples)))

    def result(sample: int) -> dict:
        attempt = final_attempt(sample)
        tests = attempt / "tests.json" if attempt else None
        data = json.loads(tests.read_text()) if tests and tests.exists() else {}
        return {
            "sample": sample,
            "attempt": int(attempt.name) if attempt else None,
            "all_passed": None if sample in infrastructure_failures else data.get("all_passed", False),
            "tests_passed": data.get("passed"),
            "tests_total": data.get("total"),
            "cases": [case["passed"] for case in data.get("cases", [])],
        }

    return [result(sample) for sample in range(samples)]


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
