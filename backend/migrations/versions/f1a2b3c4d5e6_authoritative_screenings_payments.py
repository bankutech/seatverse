"""Add authoritative screening linkage and payment intent/webhook tables."""
from alembic import op
import sqlalchemy as sa

revision = "f1a2b3c4d5e6"
down_revision = "e741db103ac2"


def upgrade() -> None:
    op.add_column("screenings", sa.Column("event_id", sa.Integer(), nullable=True))
    op.add_column("screenings", sa.Column("venue_id", sa.Integer(), nullable=True))
    op.add_column("screenings", sa.Column("price_cents", sa.Integer(), nullable=True))
    op.add_column("screenings", sa.Column("screening_snapshot", sa.JSON(), nullable=True))
    op.create_foreign_key("fk_screenings_event_id", "screenings", "events", ["event_id"], ["id"], ondelete="SET NULL")
    op.create_foreign_key("fk_screenings_venue_id", "screenings", "venues", ["venue_id"], ["id"], ondelete="RESTRICT")
    op.create_unique_constraint("uq_screenings_event_id", "screenings", ["event_id"])
    op.create_check_constraint("ck_screenings_price", "screenings", "price_cents IS NULL OR price_cents >= 0")
    op.create_index("ix_screenings_event_id", "screenings", ["event_id"])
    op.create_index("ix_screenings_venue_id", "screenings", ["venue_id"])

    op.create_table(
        "payment_intents",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intent_ref", sa.String(40), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("booking_id", sa.Integer(), sa.ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reservation_ids", sa.JSON(), nullable=False),
        sa.Column("amount_cents", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("provider", sa.String(24), nullable=False),
        sa.Column("provider_intent_id", sa.String(80), nullable=True),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("failure_reason", sa.Text(), nullable=True),
        sa.Column("idempotency_key", sa.String(128), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("intent_ref", name="uq_payment_intents_intent_ref"),
        sa.UniqueConstraint("provider_intent_id", name="uq_payment_intents_provider_intent_id"),
        sa.CheckConstraint(
            "status IN ('pending', 'authorized', 'succeeded', 'failed', 'expired', 'cancelled', 'refund_pending', 'refunded')",
            name="ck_payment_intents_status",
        ),
        sa.CheckConstraint("amount_cents >= 0", name="ck_payment_intents_amount"),
    )
    op.create_index("ix_payment_intents_intent_ref", "payment_intents", ["intent_ref"])
    op.create_index("ix_payment_intents_event_id", "payment_intents", ["event_id"])
    op.create_index("ix_payment_intents_user_created", "payment_intents", ["user_id", "created_at"])
    op.create_index("ix_payment_intents_status_expires", "payment_intents", ["status", "expires_at"])
    op.create_index(
        "uq_payment_intents_user_idem",
        "payment_intents",
        ["user_id", "idempotency_key"],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
    )

    op.create_table(
        "payment_webhook_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("provider", sa.String(24), nullable=False),
        sa.Column("event_id", sa.String(128), nullable=False),
        sa.Column("intent_ref", sa.String(40), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("received_at", sa.DateTime(), nullable=False),
        sa.Column("processed_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("provider", "event_id", name="uq_payment_webhook_provider_event"),
    )
    op.create_index("ix_payment_webhook_intent_ref", "payment_webhook_events", ["intent_ref"])


def downgrade() -> None:
    op.drop_table("payment_webhook_events")
    op.drop_table("payment_intents")
    op.drop_index("ix_screenings_venue_id", table_name="screenings")
    op.drop_index("ix_screenings_event_id", table_name="screenings")
    op.drop_constraint("ck_screenings_price", "screenings", type_="check")
    op.drop_constraint("uq_screenings_event_id", "screenings", type_="unique")
    op.drop_constraint("fk_screenings_venue_id", "screenings", type_="foreignkey")
    op.drop_constraint("fk_screenings_event_id", "screenings", type_="foreignkey")
    op.drop_column("screenings", "screening_snapshot")
    op.drop_column("screenings", "price_cents")
    op.drop_column("screenings", "venue_id")
    op.drop_column("screenings", "event_id")
