"""Authentication endpoints (register, login, profile)."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.auth import create_access_token, get_current_user, hash_password, verify_password
from api.database import get_db
from api.models import User
from api.schemas import AuthResponse, LoginRequest, RegisterRequest, UserResponse
from api.services.rate_limit import client_ip, enforce_rate_limit

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _to_user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        phone=user.phone,
        role=user.role,
        notify_on_arrival=user.notify_on_arrival,
        created_at=user.created_at,
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    enforce_rate_limit(
        db,
        scope="auth_register_ip",
        subject=client_ip(request),
        limit=20,
        window_seconds=60,
        detail="Too many registration attempts. Please wait a minute before trying again.",
    )
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    user = User(
        name=payload.name.strip(),
        email=normalized_email,
        phone=payload.phone.strip() if payload.phone else None,
        password_hash=hash_password(payload.password),
        role="user",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.email, user.role, user.auth_version)
    return AuthResponse(access_token=token, user=_to_user_response(user))


@router.post("/login", response_model=AuthResponse)
def login_user(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()
    enforce_rate_limit(
        db,
        scope="auth_login_ip",
        subject=client_ip(request),
        limit=20,
        window_seconds=60,
        detail="Too many sign-in attempts from this network. Please wait before trying again.",
    )
    enforce_rate_limit(
        db,
        scope="auth_login_email",
        subject=normalized_email,
        limit=8,
        window_seconds=60,
        detail="Too many sign-in attempts for this account. Please wait a minute before trying again.",
    )
    user = db.scalar(select(User).where(User.email == normalized_email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(user.id, user.email, user.role, user.auth_version)
    return AuthResponse(access_token=token, user=_to_user_response(user))


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return _to_user_response(current_user)
