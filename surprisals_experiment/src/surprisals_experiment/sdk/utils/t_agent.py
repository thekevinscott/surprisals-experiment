"""A fresh Pi executor with live thinking and text callbacks."""

import json
import shlex
from pathlib import Path
from collections.abc import Callable

from .receive_event import receive_event
from .infra_failure import ProviderFailure
from .work_limit import TWorkLimitReached
from surprisals_experiment.config import T_MAX_ASSISTANT_MESSAGES
from .retrying_pi_agent import RetryingPiAgent

MODELS = ".pi/agent/models.json"


class TAgent(RetryingPiAgent):
    def __init__(
        self,
        provider: str,
        model: str,
        *,
        route: str,
        api_key: str,
        instructions: str,
        on_delta: Callable[[str, str], None] | None,
        thinking: str | None = None,
    ):
        super().__init__(provider, model=model, api_key=api_key)
        self.route = route
        self.instructions = instructions
        self.on_delta = on_delta
        self.thinking = thinking
        self.assistant_messages = 0
        self.last_assistant = None

    def command(self) -> str:
        return (
            super().command("@/advice/advice.md")
            + " --tools read,write"
            + " --append-system-prompt "
            + shlex.quote(self.instructions)
            + (f" --thinking {self.thinking}" if self.thinking else "")
        )

    def stage_auth(self, home) -> None:
        super().stage_auth(home)
        content, _ = home.files[MODELS]
        models = json.loads(content)
        # One provider keeps T's behavior fixed.
        models["providers"][self.provider]["compat"] = {
            "openRouterRouting": {"only": [self.route], "allow_fallbacks": False}
        }
        home.write(MODELS, json.dumps(models))
        home.write(".pi/agent/extensions/provider-idle.js",
                   Path(__file__).with_name("provider_idle.js").read_text())

    def receive(self, event: dict) -> None:
        message = event.get("message", {})
        if event["type"] == "message_end" and message.get("role") == "assistant":
            self.last_assistant = message
        if event["type"] == "agent_end":
            for completed in event.get("messages", []):
                if completed.get("role") == "assistant":
                    self.last_assistant = completed
        if (event["type"] == "message_end" and message.get("role") == "assistant"
                and message.get("stopReason") not in ("error", "aborted")):
            self.assistant_messages += 1
            if self.assistant_messages >= T_MAX_ASSISTANT_MESSAGES:
                raise TWorkLimitReached(T_MAX_ASSISTANT_MESSAGES, self.assistant_messages)
        receive_event(event, on_delta=self.on_delta)

    def check_finished(self, exit_code: int) -> None:
        # JSON print mode can exit 0 after Pi exhausts its provider retries.
        # Check only after exit/draining stdout, so recovered errors remain valid.
        message = self.last_assistant or {}
        if exit_code != 0 or message.get("stopReason") not in ("stop", "length"):
            raise ProviderFailure(message.get("errorMessage") or
                                  f"T did not finish: exit={exit_code}, stop={message.get('stopReason')}")
