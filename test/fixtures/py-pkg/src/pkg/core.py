from . import models
from .util import helper


def work():
    return models.value() + helper()
