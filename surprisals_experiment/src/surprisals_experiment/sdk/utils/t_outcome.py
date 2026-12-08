"""One completion rule for live T events and historical recovery."""

from .infra_failure import ProviderFailure


def check_finished(exit_code: int, message: dict | None) -> None:
    message = message or {}
    if exit_code != 0 or message.get("stopReason") not in ("stop", "length"):
        raise ProviderFailure(message.get("errorMessage") or
                              f"T did not finish: exit={exit_code}, stop={message.get('stopReason')}")
