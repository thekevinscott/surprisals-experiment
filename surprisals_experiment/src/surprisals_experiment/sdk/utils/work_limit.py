"""T's own work budget is distinct from infrastructure timeouts."""


class TWorkLimitReached(Exception):
    def __init__(self, limit: int, observed: int):
        self.limit = limit
        self.observed = observed
        super().__init__(f"T reached its {limit}-assistant-message work limit")
