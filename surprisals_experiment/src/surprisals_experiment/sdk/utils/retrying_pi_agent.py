"""Stage the Pi retry settings in T's fresh home."""

import json

from botbox import PiAgent

from surprisals_experiment.retry_policy.pi_settings import pi_settings
from surprisals_experiment.retry_policy.constants import PI_HTTP_IDLE_TIMEOUT_MS


class RetryingPiAgent(PiAgent):
    def stage_auth(self, home) -> None:
        super().stage_auth(home)
        home.write(".pi/agent/settings.json", json.dumps({
            "retry": pi_settings(),
            "httpIdleTimeoutMs": PI_HTTP_IDLE_TIMEOUT_MS,
            "compaction": {"enabled": True},
        }))
