"""Payment boundary.

SeatVerse never accepts or stores raw card data. Booking confirmation asks a
PaymentGateway to authorise a charge or manage payment intents using only an
amount, currency, and reference. Production checkout remains fail closed until
an authorized external PSP adapter is configured.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from .config import get_settings


@dataclass(frozen=True)
class ChargeRequest:
    amount_cents: int
    currency: str
    reference: str
    description: str


@dataclass(frozen=True)
class ChargeResult:
    approved: bool
    provider: str
    provider_reference: str
    message: str = ""


@dataclass(frozen=True)
class IntentRequest:
    intent_ref: str
    amount_cents: int
    currency: str
    description: str


@dataclass(frozen=True)
class IntentResult:
    accepted: bool
    provider: str
    provider_intent_id: str
    message: str = ""


@dataclass(frozen=True)
class RefundRequest:
    provider_intent_id: str
    amount_cents: int
    currency: str
    reason: str


@dataclass(frozen=True)
class RefundResult:
    refunded: bool
    provider: str
    refund_reference: str
    message: str = ""


class PaymentGateway(Protocol):
    name: str

    def charge(self, request: ChargeRequest) -> ChargeResult: ...

    def create_intent(self, request: IntentRequest) -> IntentResult: ...

    def refund(self, request: RefundRequest) -> RefundResult: ...


class DemoPaymentGateway:
    """Instant approval for demonstration inventory only."""

    name = "demo"

    def charge(self, request: ChargeRequest) -> ChargeResult:
        return ChargeResult(
            approved=True,
            provider=self.name,
            provider_reference=f"demo_{request.reference}",
            message="Demo payment approved. No funds were moved.",
        )

    def create_intent(self, request: IntentRequest) -> IntentResult:
        return IntentResult(
            accepted=True,
            provider=self.name,
            provider_intent_id=f"demo_pi_{request.intent_ref}",
            message="Demo payment intent created. No funds were moved.",
        )

    def refund(self, request: RefundRequest) -> RefundResult:
        return RefundResult(
            refunded=True,
            provider=self.name,
            refund_reference=f"demo_re_{request.provider_intent_id}",
            message="Demo refund completed. No funds were moved.",
        )


class PaymentNotConfiguredGateway:
    name = "unconfigured"

    def charge(self, request: ChargeRequest) -> ChargeResult:
        return ChargeResult(
            approved=False,
            provider=self.name,
            provider_reference="",
            message="No payment provider is configured for this environment.",
        )

    def create_intent(self, request: IntentRequest) -> IntentResult:
        return IntentResult(
            accepted=False,
            provider=self.name,
            provider_intent_id="",
            message="No payment provider is configured for this environment.",
        )

    def refund(self, request: RefundRequest) -> RefundResult:
        return RefundResult(
            refunded=False,
            provider=self.name,
            refund_reference="",
            message="No payment provider is configured for this environment.",
        )


def get_gateway() -> PaymentGateway:
    provider = get_settings().payment_provider
    if provider == "demo":
        return DemoPaymentGateway()
    return PaymentNotConfiguredGateway()
