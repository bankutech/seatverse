"""Add partial index for active reservation expiry sweeps.

Revision ID: d4a2f7b9e1c3
Revises: c8e3f1a2b4d9
Create Date: 2026-12-26 17:20:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d4a2f7b9e1c3"
down_revision = "c8e3f1a2b4d9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_reservations_active_expires",
        "reservations",
        ["expires_at"],
        unique=False,
        postgresql_where=sa.text("status = 'active'"),
        sqlite_where=sa.text("status = 'active'"),
    )


def downgrade() -> None:
    op.drop_index("ix_reservations_active_expires", table_name="reservations")
