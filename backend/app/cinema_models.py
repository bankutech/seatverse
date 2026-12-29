"""Pilot data stays separate from real reservations and tickets."""

from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Integer,
    String,
    DateTime,
    ForeignKey,
    UniqueConstraint,
    JSON,
    CheckConstraint,
    Boolean,
)
from .database import Base


class Film(Base):
    __tablename__ = "films"
    slug = Column(String(100), primary_key=True)
    title = Column(String(160), nullable=False, index=True)
    language = Column(String(60), nullable=False, index=True)
    release = Column(String(10), nullable=False)
    details = Column(JSON, nullable=False)


class Screening(Base):
    __tablename__ = "screenings"
    __table_args__ = (
        UniqueConstraint("cinema", "city", "room", "starts"),
        CheckConstraint("price_cents IS NULL OR price_cents >= 0", name="ck_screenings_price"),
    )
    id = Column(Integer, primary_key=True)
    film = Column(ForeignKey("films.slug"), nullable=False, index=True)
    city = Column(String(80), nullable=False, index=True)
    cinema = Column(String(120), nullable=False)
    room = Column(String(60), nullable=False)
    starts = Column(DateTime, nullable=False, index=True)
    owner = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    event_id = Column(Integer, ForeignKey("events.id", ondelete="SET NULL"), nullable=True, unique=True, index=True)
    venue_id = Column(Integer, ForeignKey("venues.id", ondelete="RESTRICT"), nullable=True, index=True)
    price_cents = Column(Integer, nullable=True)
    screening_snapshot = Column(JSON, nullable=True)
    details = Column(JSON, nullable=False)


class Review(Base):
    __tablename__ = "film_reviews"
    __table_args__ = (
        UniqueConstraint("film", "author"),
        CheckConstraint("stars between 1 and 5"),
    )
    id = Column(Integer, primary_key=True)
    film = Column(ForeignKey("films.slug"), nullable=False, index=True)
    author = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    stars = Column(Integer, nullable=False)
    body = Column(String(2000), nullable=False)
    created = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc).replace(tzinfo=None),
    )
    hidden = Column(Boolean, nullable=False, default=False)


class Feedback(Base):
    __tablename__ = "film_feedback"
    review = Column(ForeignKey("film_reviews.id", ondelete="CASCADE"), primary_key=True)
    viewer = Column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    kind = Column(String(10), primary_key=True)


class SavedFilm(Base):
    __tablename__ = "saved_films"
    film = Column(ForeignKey("films.slug"), primary_key=True)
    viewer = Column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class Trial(Base):
    __tablename__ = "cinema_trials"
    reference = Column(String(50), primary_key=True)
    scope = Column(String(100), nullable=False, index=True)
    actor = Column(String(100), nullable=False, index=True)
    room = Column(String(32), nullable=False)
    selection = Column(JSON, nullable=False)
    expires = Column(DateTime, nullable=False, index=True)
    state = Column(String(16), nullable=False)
    amount = Column(Integer, nullable=False)
