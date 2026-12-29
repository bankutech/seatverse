"""Additive cinema pilot schema. Preserve original show geometry."""
from alembic import op
import sqlalchemy as sa

revision = "e741db103ac2"
down_revision = "d4a2f7b9e1c3"


def upgrade() -> None:
    op.add_column("events", sa.Column("venue_snapshot", sa.JSON(), nullable=True))
    op.execute("UPDATE events SET venue_snapshot = venues.config FROM venues WHERE venues.id = events.venue_id")

    op.create_table(
        "films",
        sa.Column("slug", sa.String(100), primary_key=True),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("language", sa.String(60), nullable=False),
        sa.Column("release", sa.String(10), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
    )
    op.create_index("ix_films_title", "films", ["title"])
    op.create_index("ix_films_language", "films", ["language"])

    op.create_table(
        "screenings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("film", sa.String(100), sa.ForeignKey("films.slug"), nullable=False),
        sa.Column("city", sa.String(80), nullable=False),
        sa.Column("cinema", sa.String(120), nullable=False),
        sa.Column("room", sa.String(60), nullable=False),
        sa.Column("starts", sa.DateTime(), nullable=False),
        sa.Column("owner", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.UniqueConstraint("cinema", "city", "room", "starts"),
    )
    op.create_index("ix_screenings_film", "screenings", ["film"])
    op.create_index("ix_screenings_city", "screenings", ["city"])
    op.create_index("ix_screenings_starts", "screenings", ["starts"])

    op.create_table(
        "film_reviews",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("film", sa.String(100), sa.ForeignKey("films.slug"), nullable=False),
        sa.Column("author", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("stars", sa.Integer(), nullable=False),
        sa.Column("body", sa.String(2000), nullable=False),
        sa.Column("created", sa.DateTime(), nullable=False),
        sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.UniqueConstraint("film", "author"),
        sa.CheckConstraint("stars between 1 and 5"),
    )
    op.create_index("ix_film_reviews_film", "film_reviews", ["film"])

    op.create_table(
        "film_feedback",
        sa.Column("review", sa.Integer(), sa.ForeignKey("film_reviews.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("viewer", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("kind", sa.String(10), primary_key=True),
    )

    op.create_table(
        "saved_films",
        sa.Column("film", sa.String(100), sa.ForeignKey("films.slug"), primary_key=True),
        sa.Column("viewer", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    )

    op.create_table(
        "cinema_trials",
        sa.Column("reference", sa.String(50), primary_key=True),
        sa.Column("scope", sa.String(100), nullable=False),
        sa.Column("actor", sa.String(100), nullable=False),
        sa.Column("room", sa.String(32), nullable=False),
        sa.Column("selection", sa.JSON(), nullable=False),
        sa.Column("expires", sa.DateTime(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
    )
    op.create_index("ix_cinema_trials_scope", "cinema_trials", ["scope"])
    op.create_index("ix_cinema_trials_actor", "cinema_trials", ["actor"])
    op.create_index("ix_cinema_trials_expires", "cinema_trials", ["expires"])


def downgrade() -> None:
    op.drop_table("cinema_trials")
    op.drop_table("saved_films")
    op.drop_table("film_feedback")
    op.drop_table("film_reviews")
    op.drop_table("screenings")
    op.drop_table("films")
    op.drop_column("events", "venue_snapshot")
