from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import _enforce_cookie_csrf, _extract_token, bearer_scheme, client_ip, get_current_user, get_optional_user
from ..models import RevokedToken, User, utcnow
from ..rate_limit import limiter, rate_limit
from ..schemas import LoginIn, RegisterIn, TokenOut, UserOut
from ..security import create_access_token, decode_access_token, hash_password, verify_password
from ..services.audit import record_audit

logger = logging.getLogger("seatverse.auth")
router = APIRouter(prefix="/auth", tags=["auth"])


def _set_auth_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        path="/api",
        max_age=settings.access_token_minutes * 60,
    )


def _token_response(response: Response, user: User) -> TokenOut:
    token, expires_at = create_access_token(user.id, user.role)
    _set_auth_cookie(response, token)
    return TokenOut(access_token=token, expires_at=expires_at, user=UserOut.model_validate(user))


@router.post(
    "/register",
    response_model=TokenOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth", "auth_rate_limit_per_minute"))],
)
def register(payload: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)) -> TokenOut:
    email = payload.email.strip().lower()
    if get_settings().demo_identity_blocked(email):
        raise HTTPException(422, "This address is reserved.")
    existing = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "email_taken", "message": "An account with this email already exists."},
        )
    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name,
        role="attendee",
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "email_taken", "message": "An account with this email already exists."},
        ) from None
    record_audit(
        db, action="user.registered", entity_type="user", entity_id=user.id, actor_user_id=user.id, ip_address=client_ip(request)
    )
    db.commit()
    return _token_response(response, user)


@router.post(
    "/login",
    response_model=TokenOut,
    dependencies=[Depends(rate_limit("auth", "auth_rate_limit_per_minute"))],
)
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)) -> TokenOut:
    settings = get_settings()
    email = payload.email.strip().lower()
    account_key = f"login_account:{email}"
    if settings.rate_limit_enabled:
        retry_after = limiter.check(account_key, settings.account_login_limit_per_minute)
        if retry_after is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={"code": "account_rate_limited", "message": "Too many failed login attempts for this account."},
                headers={"Retry-After": str(int(retry_after) + 1)},
            )
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if user is None or settings.demo_identity_blocked(email) or not verify_password(payload.password, user.password_hash):
        if settings.rate_limit_enabled:
            retry_after = limiter.hit(account_key, settings.account_login_limit_per_minute)
            if retry_after is not None:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail={"code": "account_rate_limited", "message": "Too many failed login attempts for this account."},
                    headers={"Retry-After": str(int(retry_after) + 1)},
                )
        if user is not None:
            record_audit(
                db,
                action="auth.login_failed",
                entity_type="user",
                entity_id=user.id,
                actor_user_id=user.id,
                ip_address=client_ip(request),
            )
            db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "invalid_credentials", "message": "Email or password is incorrect."},
            headers={"WWW-Authenticate": "Bearer"},
        )
    record_audit(db, action="auth.login", entity_type="user", entity_id=user.id, actor_user_id=user.id, ip_address=client_ip(request))
    db.commit()
    return _token_response(response, user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Response:
    settings = get_settings()
    raw, from_cookie = _extract_token(request, credentials)
    if from_cookie:
        _enforce_cookie_csrf(request)
    payload: dict | None = None
    if raw:
        try:
            payload = decode_access_token(raw)
        except Exception:
            payload = None
    if payload and payload.get("jti") and payload.get("exp"):
        jti = str(payload["jti"])
        exists = db.execute(select(RevokedToken.id).where(RevokedToken.jti == jti)).scalar_one_or_none()
        if exists is None:
            exp_dt = datetime.fromtimestamp(int(payload["exp"]), tz=timezone.utc).replace(tzinfo=None)
            db.add(RevokedToken(jti=jti, expires_at=exp_dt))
            db.commit()
    response.delete_cookie(key=settings.auth_cookie_name, path="/api")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/session", response_model=UserOut | None)
def session(user: User | None = Depends(get_optional_user)):
    return user


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> User:
    return user
