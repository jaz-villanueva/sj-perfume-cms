"""Fixed settings for the forecasting pipeline.

Each value is a default that Jaz should confirm (see the README). Changing a
value here changes every output, so keep the tests in step with it.
"""

from __future__ import annotations

HORIZON_WEEKS = 8
"""Weeks forecast ahead for every product."""

HOLDOUT_WEEKS = 8
"""Most recent weeks used as held-out data in the backtest."""

MIN_TRAIN_WEEKS = 4
"""Weeks of history a backtest origin needs before it is scored."""

MIN_HISTORY_WEEKS = 12
"""Below this many weeks a product uses the pooled method and is low confidence."""

MAX_ZERO_SHARE = 0.30
"""A product with more than this share of zero-unit weeks is low confidence."""

SPIKE_WINDOW_WEEKS = 8
"""Number of prior weeks whose median is the spike baseline."""

SPIKE_MULTIPLIER = 3.0
"""A week above this multiple of the prior-window median is a one-off spike."""

DEFAULT_LEAD_TIME_WEEKS = 2
"""Supplier lead time used for reorder suggestions unless overridden."""
