"""Evaluate every generated solution on every testcase and leave results in tests.json."""

import json
import time
from dataclasses import asdict
from pathlib import Path

from surprisals_experiment.config import Config
from run_database import QuestionDatabase
from ..utils.infra_failure import ProviderFailure
from ..utils.write import write
from .run_test_suite_for_t import run_test_suite_for_t
from .results import TestResult, TestSuiteResult


async def run_test_suite(
    config: Config, solutions: list[Path], problem: QuestionDatabase,
) -> None:
    test_suite = await problem.test_suite
    for solution in solutions:
        started = time.monotonic()
        generation = solution.parent / "generation.json"
        record = json.loads(generation.read_text()) if generation.exists() else {}
        work_limit = record.get("work_limit")
        if not work_limit and (record.get("failure_kind") in ("docker", "provider")
                               or record.get("timed_out") or record.get("exit_code", 0) != 0):
            raise ProviderFailure("Cannot score an infrastructure failure")
        if work_limit:
            result = TestSuiteResult([
                TestResult(index, False, "work_limit", "", "T exceeded its work budget", None)
                for index in range(len(test_suite))
            ])
        else:
            result = await run_test_suite_for_t(test_suite, solution)
        duration = round(time.monotonic() - started, 3)
        write(solution.parent / "tests.json", json.dumps({
            "duration_seconds": duration,
            "passed": result.passed,
            "failed": result.failed,
            "total": result.total,
            "all_passed": result.all_passed,
            "cases": [asdict(case) for case in result.cases],
        }, indent=2) + "\n")
