"""T's own work budget is distinct from infrastructure timeouts."""


class TWorkLimitReached(Exception):
    def __init__(self, limit: int, observed: int, *, kind: str = "assistant_messages"):
        self.kind = kind
        self.limit = limit
        self.observed = observed
        super().__init__(f"T reached its {limit} {kind} work limit")
