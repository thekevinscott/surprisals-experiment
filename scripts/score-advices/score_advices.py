"""Start a RunPod scorer, give every character-arm advice a surprisal score, release the pod."""

import argparse
import asyncio
import json
import os
import signal
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx2
from openai import BadRequestError

from surprisals_experiment.config import SCORER_MODEL
from surprisals_experiment.sdk.advice_measure import AdviceMeasure
from surprisals_experiment.sdk.utils.write import write

EXPERIMENTS = Path(__file__).resolve().parents[2] / "experiments"
RUNS = EXPERIMENTS / "surprisal" / "runs"
POD_ID_FILE = EXPERIMENTS / "score-char-advices" / "pod_id.txt"
API = "https://api.runpod.io/v2"
POD_NAME = "surprisal-scorer-24k"
POD = {
    "name": POD_NAME,
    "image": "vllm/vllm-openai:v0.30.0",
    "cloud": "SECURE",
    "gpu": {"id": "NVIDIA H100 80GB HBM3", "count": 1},
    "disk": 100,
    "ports": ["8000/http"],
    "entrypoint": ["python3", "-m", "vllm.entrypoints.openai.api_server"],
    "cmd": [
        "--model", SCORER_MODEL,
        "--host", "0.0.0.0",
        "--port", "8000",
        "--max-model-len", "24576",
        "--enable-chunked-prefill",
        "--max-num-batched-tokens", "8192",
        "--gpu-memory-utilization", "0.85",
    ],
}
READY_TIMEOUT = 1800
RELEASE_TIMEOUT = 120
CONCURRENCY = 32


def stamp(message: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {message}", flush=True)


def request(method: str, url: str, key: str | None = None, **kwargs) -> httpx2.Response:
    # Cloudflare returns 403 without a browser User-Agent.
    headers = {"User-Agent": "Mozilla/5.0"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return httpx2.request(method, url, headers=headers, timeout=30, **kwargs)


def create_pod(key: str) -> str:
    result = request("POST", f"{API}/pods", key, json=POD)
    if result.status_code != 201:
        raise RuntimeError(f"Pod create returned {result.status_code}: {result.text}")
    pod = result.json()
    stamp(f"Created pod {pod['id']} at ${pod.get('cost')}/hr")
    return pod["id"]


def scorer_settings(pod: dict) -> dict:
    cmd = pod["cmd"]
    flags = {flag: cmd[cmd.index(flag) + 1] if flag in cmd else None for flag in ("--model", "--max-model-len")}
    return {"image": pod["image"], **flags}


def start_pod(pod_id: str, key: str) -> None:
    result = request("POST", f"{API}/pods/{pod_id}/action", key, json={"action": "start"})
    if result.status_code != 200:
        raise RuntimeError(f"Pod start returned {result.status_code}: {result.text}")
    stamp(f"Started pod {pod_id} at ${result.json().get('cost')}/hr")


def wait_ready(pod_id: str, key: str) -> str:
    base_url = f"https://{pod_id}-8000.proxy.runpod.net/v1"
    deadline = time.monotonic() + READY_TIMEOUT
    last = printed = None
    while time.monotonic() < deadline:
        try:
            models = request("GET", f"{base_url}/models").status_code
        except httpx2.HTTPError as error:
            models = type(error).__name__
        if models == 200:
            stamp(f"Pod {pod_id} ready")
            return base_url
        try:
            pod = request("GET", f"{API}/pods/{pod_id}", key).json().get("status")
        except (httpx2.HTTPError, ValueError) as error:
            pod = type(error).__name__
        if pod in ("EXITED", "ERROR"):
            raise RuntimeError(f"Pod {pod_id} became {pod} before it was ready")
        status = f"Pod {pod_id} {pod}, /v1/models {models}"
        if status != last or time.monotonic() - printed >= 30:
            stamp(status)
            last, printed = status, time.monotonic()
        time.sleep(10)
    raise TimeoutError(f"Pod {pod_id} did not become ready")


def release(pod_id: str, key: str, *, owned: bool) -> bool:
    """Delete a pod this script created; only stop one it did not."""
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    url = f"{API}/pods/{pod_id}"
    done, final, accepted = ("Deleted", "TERMINATED", (204, 404)) if owned else ("Stopped", "EXITED", (200, 409))
    deadline = time.monotonic() + RELEASE_TIMEOUT
    sent = False
    while time.monotonic() < deadline:
        try:
            if not sent:
                result = request("DELETE", url, key) if owned else request("POST", f"{url}/action", key, json={"action": "stop"})
                sent = result.status_code in accepted
                if not sent:
                    stamp(f"Pod {pod_id} release returned {result.status_code}: {result.text}")
            if sent:
                result = request("GET", url, key)
                if result.status_code == 404 or result.json().get("status") == final:
                    stamp(f"{done} pod {pod_id}")
                    if POD_ID_FILE.exists() and POD_ID_FILE.read_text().strip() == pod_id:
                        POD_ID_FILE.unlink()
                    return True
        except (httpx2.HTTPError, ValueError) as error:
            stamp(f"Pod {pod_id} release: {error}")
        time.sleep(2)
    flag = "--delete-pod" if owned else "--stop-pod"
    stamp(f"!!!!! POD {pod_id} NOT CONFIRMED {done.upper()}. IT MAY STILL BE BILLING. Rerun with {flag} {pod_id} !!!!!")
    return False


async def score(base_url: str) -> bool:
    measure = AdviceMeasure("surprisal", base_url=base_url, model=SCORER_MODEL)
    advices = [
        advice
        for run in sorted(RUNS.iterdir())
        if json.loads((run / "run.json").read_text())["params"].get("cap-strategy") == "characters"
        for advice in sorted((run / "advices").glob("*/advice.txt"))
    ]
    counts = {"scored": 0, "skipped": 0, "failed": 0}
    slots = asyncio.Semaphore(CONCURRENCY)
    other_failures = False

    def report(advice: Path, outcome: str) -> None:
        print(f"[{sum(counts.values())}/{len(advices)}] {advice.parents[2].name} {advice.parent.name} {outcome}", flush=True)

    async def score_one(advice: Path) -> None:
        nonlocal other_failures
        target = advice.parent / "surprisal.json"
        if target.exists():
            counts["skipped"] += 1
            report(advice, "skipped")
            return
        try:
            async with slots:
                bits, tokens = await measure.score(advice.read_bytes().decode("utf-8"))
        except Exception as error:
            counts["failed"] += 1
            report(advice, f"failed: {error}")
            if isinstance(error, BadRequestError) and "context limit" in str(error):
                write(target, json.dumps({"error": str(error), "scorer_model": SCORER_MODEL}, indent=2) + "\n")
            else:
                other_failures = True
            return
        write(target, json.dumps({"score": bits, "tokens": tokens, "scorer_model": SCORER_MODEL}, indent=2) + "\n")
        counts["scored"] += 1
        report(advice, f"{bits:.1f} bits")

    await asyncio.gather(*map(score_one, advices))
    stamp(str(counts))
    return not other_failures


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--delete-pod", metavar="ID", help="Only delete this pod and confirm it is gone")
    parser.add_argument("--stop-pod", metavar="ID", help="Only stop this pod and confirm it has exited")
    args = parser.parse_args()
    key = os.environ["RUNPOD_API_KEY"]
    if args.delete_pod or args.stop_pod:
        return 0 if release(args.delete_pod or args.stop_pod, key, owned=bool(args.delete_pod)) else 1

    result = request("GET", f"{API}/pods", key)
    result.raise_for_status()
    existing = [pod for pod in result.json()["pods"] if pod["name"] == POD_NAME]
    if len(existing) > 1 or existing and existing[0]["status"] != "EXITED":
        for pod in existing:
            print(f"Pod {pod['id']} named {POD_NAME} is {pod['status']}; not touching it", flush=True)
        return 1
    if existing:
        result = request("GET", f"{API}/pods/{existing[0]['id']}", key)
        result.raise_for_status()
        if (found := scorer_settings(result.json())) != (wanted := scorer_settings(POD)):
            print(f"Pod {existing[0]['id']} has {found}, wanted {wanted}", flush=True)
            return 1

    # SIGTERM unwinds like Ctrl-C so the finally below releases the pod.
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    pod_id = None
    scored = released = False
    try:
        if existing:
            pod_id = existing[0]["id"]
            start_pod(pod_id, key)
        else:
            pod_id = create_pod(key)
        write(POD_ID_FILE, pod_id + "\n")
        scored = asyncio.run(score(wait_ready(pod_id, key)))
    finally:
        if pod_id:
            released = release(pod_id, key, owned=not existing)
    return 0 if scored and released else 1


if __name__ == "__main__":
    sys.exit(main())
