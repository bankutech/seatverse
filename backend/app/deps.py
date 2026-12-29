from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .models import RevokedToken, User
from .rate_limit import client_key
from .security import decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)

ROLE_RANK = {"attendee": 0, "organizer": 1, "admin": 2}
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _unauthorized(message: str = "Authentication required.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "unauthorized", "message": message},
        headers={"WWW-Authenticate": "Bearer"},
    )


def _extract_token(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
) -> tuple[str | None, bool]:
    if credentials is not None and credentials.scheme.lower() == "bearer":
        return credentials.credentials, False
    cookie_token = request.cookies.get(get_settings().auth_cookie_name)
    if cookie_token:
        return cookie_token, True
    return None, False


def _enforce_cookie_csrf(request: Request) -> None:
    if request.method in SAFE_METHODS:
        return
    if request.headers.get("x-requested-with"):
        return
    origin = request.headers.get("origin")
    if origin and origin in get_settings().cors_origin_list:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={"code": "csrf_required", "message": "Missing CSRF header for cookie-authenticated write."},
    )


def _is_revoked(db: Session, jti: str | None) -> bool:
    if not jti:
        return False
    return db.execute(select(RevokedToken.id).where(RevokedToken.jti == jti)).scalar_one_or_none() is not None


def extract_token_payload(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = None,
) -> dict[str, Any] | None:
    raw, _from_cookie = _extract_token(request, credentials)
    if not raw:
        return None
    try:
        return decode_access_token(raw)
    except Exception:
        return None


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    raw, from_cookie = _extract_token(request, credentials)
    if not raw:
        raise _unauthorized()
    if from_cookie:
        _enforce_cookie_csrf(request)
    try:
        payload = decode_access_token(raw)
        user_id = int(payload["sub"])
    except Exception:
        raise _unauthorized("Invalid or expired token.") from None
    if _is_revoked(db, payload.get("jti")):
        raise _unauthorized("Session has been signed out.")
    user = db.get(User, user_id)
    if user is None or get_settings().demo_identity_blocked(user.email):
        raise _unauthorized("Invalid or expired token.")
    return user


def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """Return the signed-in user when a valid bearer or cookie token is present, else None."""
    raw, _from_cookie = _extract_token(request, credentials)
    if not raw:
        return None
    try:
        payload = decode_access_token(raw)
        if _is_revoked(db, payload.get("jti")):
            return None
        user = db.get(User, int(payload["sub"]))
        return user if user and not get_settings().demo_identity_blocked(user.email) else None
    except Exception:
        return None


def require_role(minimum: str) -> Callable[..., User]:
    def dependency(user: User = Depends(get_current_user)) -> User:
        if ROLE_RANK.get(user.role, -1) < ROLE_RANK[minimum]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "forbidden", "message": f"This action requires the {minimum} role."},
            )
        return user

    return dependency


require_organizer = require_role("organizer")
require_admin = require_role("admin")


def client_ip(request: Request) -> str | None:
    return client_key(request)[:64]
