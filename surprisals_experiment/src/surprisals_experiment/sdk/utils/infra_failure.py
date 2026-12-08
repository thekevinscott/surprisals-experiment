"""Infrastructure failures never supply a solution for scoring."""


class DockerFailure(RuntimeError):
    """Setup or Docker execution failed, outside the provider attempt budget."""


class ProviderFailure(RuntimeError):
    """T did not finish because its provider failed."""
