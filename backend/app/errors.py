class BadData(Exception):
    """The user's file or request cannot be processed. Becomes a 422."""


class AIError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
