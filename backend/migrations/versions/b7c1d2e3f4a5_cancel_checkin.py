"""cancellation and door check-in"""

import sqlalchemy as sa
from alembic import op

revision = "b7c1d2e3f4a5"
down_revision = "ea971c6e4659"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bookings", sa.Column("checked_in_at", sa.DateTime(), nullable=True))
    op.add_column("booking_seats", sa.Column("released", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    for constraint in sa.inspect(op.get_bind()).get_unique_constraints("booking_seats"):
        if constraint["column_names"] == ["seat_id"]:
            op.drop_constraint(constraint["name"], "booking_seats", type_="unique")
    op.create_index("uq_live_booking_seat", "booking_seats", ["seat_id"], unique=True, postgresql_where=sa.text("NOT released"))


def downgrade() -> None:
    op.drop_index("uq_live_booking_seat", "booking_seats")
    op.execute("DELETE FROM booking_seats WHERE released")
    op.create_unique_constraint("booking_seats_seat_id_key", "booking_seats", ["seat_id"])
    op.drop_column("booking_seats", "released")
    op.drop_column("bookings", "checked_in_at")
