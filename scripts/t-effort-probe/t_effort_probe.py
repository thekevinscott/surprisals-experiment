"""Give T one prompt at several thinking levels and compare the thinking traces."""

import argparse
import asyncio
import json
import time
from datetime import datetime
from pathlib import Path

from dotenv import dotenv_values, find_dotenv

from surprisals_experiment.config import SCORER_MODEL, T_MODEL, T_PROVIDERS, U_MODEL, U_PROVIDER, U_THINKING, Config
from surprisals_experiment.sdk.prompt_t import prompt_t


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prompt", default="What is the meaning of life?")
    parser.add_argument("--levels", nargs="+", default=["low", "medium", "xhigh"])
    parser.add_argument(
        "--output", type=Path, default=Path("/tmp/claude/t-effort-probe") / datetime.now().strftime("%Y%m%d-%H%M%S")
    )
    args = parser.parse_args()

    config = Config(
        api_key=dotenv_values(find_dotenv(usecwd=True), interpolate=False)["OPENROUTER_API_KEY"],
        problem_dir=args.output,
        output=args.output,
        u_model=U_MODEL,
        u_thinking=U_THINKING,
        u_provider=U_PROVIDER,
        t_model=T_MODEL,
        t_provider=T_PROVIDERS[T_MODEL],
        scorer_model=SCORER_MODEL,
    )
    rows = []
    for level in args.levels:
        logs = args.output / level
        logs.mkdir(parents=True)
        started = time.monotonic()
        await prompt_t(config, args.prompt, output=logs / "src", logs=logs, thinking=level)
        seconds = time.monotonic() - started
        transcript, = logs.glob("transcripts/*/*.jsonl")
        entries = [json.loads(line) for line in transcript.read_text().splitlines()]
        assistants = [entry["message"] for entry in entries
                      if entry["type"] == "message" and entry["message"]["role"] == "assistant"]
        thinking = "\n\n".join(block["thinking"] for message in assistants
                               for block in message["content"] if block["type"] == "thinking")
        rows.append((
            level,
            ",".join(entry["thinkingLevel"] for entry in entries if entry["type"] == "thinking_level_change"),
            sum(message["usage"]["reasoning"] for message in assistants),
            len(thinking),
            sum(message["usage"]["output"] for message in assistants),
            round(seconds),
            thinking,
        ))

    columns = ("level", "recorded", "reasoning_tokens", "thinking_chars", "output_tokens", "wall_seconds")
    print(("{:<8}{:<10}{:>17}{:>15}{:>14}{:>13}").format(*columns))
    for row in rows:
        print(("{:<8}{:<10}{:>17}{:>15}{:>14}{:>13}").format(*row[:-1]))
    for row in rows:
        print(f"\n--- {row[0]} ---\n{row[-1][:600]}")
    print(f"\n{args.output}")


if __name__ == "__main__":
    asyncio.run(main())
