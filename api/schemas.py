"""Pydantic v2 request and response schemas for Safe Journey Monitoring."""

import re
from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


def _validate_lat(v: float) -> float:
    if not (-90.0 <= v <= 90.0):
        raise ValueError("Latitude must be between -90 and 90")
    return v


def _validate_lon(v: float) -> float:
    if not (-180.0 <= v <= 180.0):
        raise ValueError("Longitude must be between -180 and 180")
    return v


# -------------------------------------------------------------
# AUTH SCHEMAS
# -------------------------------------------------------------
class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def password_bytes(cls, v):
        if len(v.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    id: str
    name: str
    email: str
    phone: str | None
    role: str
    notify_on_arrival: bool
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


# -------------------------------------------------------------
# EMERGENCY CONTACT SCHEMAS
# -------------------------------------------------------------
class ContactCreateRequest(BaseModel):
    notification_enabled: bool = True
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=7, max_length=32)
    relationship_label: str | None = Field(default=None, max_length=60)

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, v: str) -> str:
        cleaned = v.strip().replace(" ", "").replace("-", "")
        if not re.fullmatch(r"\+[1-9]\d{6,14}", cleaned):
            raise ValueError("Use an international phone number, e.g. +919876543210")
        return cleaned


class ContactUpdateRequest(BaseModel):
    notification_enabled: bool | None = None
    name: str | None = Field(default=None, min_length=1, max_length=120)
    phone: str | None = Field(default=None, min_length=7, max_length=32)
    relationship_label: str | None = Field(default=None, max_length=60)


    @field_validator("phone")
    @classmethod
    def clean_updated_phone(cls, value):
        return ContactCreateRequest.clean_phone(value) if value is not None else None


class ContactVerifyRequest(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class ContactResponse(BaseModel):
    notification_enabled: bool
    id: str
    name: str
    phone: str
    relationship_label: str | None
    verified: bool
    verified_at: datetime | None
    created_at: datetime


# -------------------------------------------------------------
# SAFE JOURNEY SCHEMAS
# -------------------------------------------------------------
class JourneyCreateRequest(BaseModel):
    start_lat: float
    start_lon: float
    start_accuracy_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    start_is_manual: bool = False
    dest_lat: float
    dest_lon: float
    dest_label: str | None = Field(default=None, max_length=255)
    route_label: Literal["lower_predicted_risk", "shortest"] = "lower_predicted_risk"
    travel_hour: int = Field(default=21, ge=0, le=23)
    consent_confirmed: bool
    notify_contacts_on_arrival: bool = False

    @field_validator("start_lat", "dest_lat")
    @classmethod
    def check_lat(cls, v: float) -> float:
        return _validate_lat(v)

    @field_validator("start_lon", "dest_lon")
    @classmethod
    def check_lon(cls, v: float) -> float:
        return _validate_lon(v)


class LocationUpdateRequest(BaseModel):
    latitude: float
    longitude: float
    accuracy_m: float = Field(gt=0, allow_inf_nan=False)
    recorded_at: datetime
    speed_mps: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    heading_deg: float | None = Field(default=None, ge=0, le=360)

    @field_validator("latitude")
    @classmethod
    def check_lat(cls, v: float) -> float:
        return _validate_lat(v)

    @field_validator("longitude")
    @classmethod
    def check_lon(cls, v: float) -> float:
        return _validate_lon(v)


class ConfirmSafeRequest(BaseModel):
    current_lat: float | None = None
    current_lon: float | None = None
    accuracy_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)

    @field_validator("current_lat")
    @classmethod
    def check_lat(cls, v: float) -> float:
        return _validate_lat(v) if v is not None else None

    @field_validator("current_lon")
    @classmethod
    def check_lon(cls, v: float) -> float:
        return _validate_lon(v) if v is not None else None


    @model_validator(mode="after")
    def paired_coordinates(self):
        if (self.current_lat is None) != (self.current_lon is None):
            raise ValueError("Supply both coordinates, or acknowledge safety without a GPS fix")
        return self


class RecalculateRouteRequest(BaseModel):
    current_lat: float
    current_lon: float

    @field_validator("current_lat")
    @classmethod
    def check_lat(cls, v: float) -> float:
        return _validate_lat(v)

    @field_validator("current_lon")
    @classmethod
    def check_lon(cls, v: float) -> float:
        return _validate_lon(v)


class ReportDangerRequest(BaseModel):
    @model_validator(mode="after")
    def paired_coordinates(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Supply both latitude and longitude, or neither")
        return self

    latitude: float | None = None
    longitude: float | None = None

    @field_validator("latitude")
    @classmethod
    def check_lat(cls, v: float | None) -> float | None:
        return _validate_lat(v) if v is not None else None

    @field_validator("longitude")
    @classmethod
    def check_lon(cls, v: float | None) -> float | None:
        return _validate_lon(v) if v is not None else None


class JourneyRouteResponse(BaseModel):
    id: str
    version: int
    route_label: str
    coordinates: list[list[float]]
    segments: list[dict[str, Any]]
    distance_m: float
    estimated_duration_s: int
    mean_predicted_risk: float


class JourneyResponse(BaseModel):
    id: str
    state: str
    start_lat: float
    start_lon: float
    start_accuracy_m: float | None
    start_is_manual: bool
    dest_lat: float
    dest_lon: float
    dest_label: str | None
    travel_hour: int
    notify_contacts_on_arrival: bool
    consent_confirmed: bool
    consecutive_deviation_count: int
    arrival_prompt_shown: bool
    started_at: datetime | None
    last_location_at: datetime | None
    completed_at: datetime | None
    cancelled_at: datetime | None
    created_at: datetime
    active_route: JourneyRouteResponse | None = None
    safety_check_timeout_at: datetime | None = None
    safety_check_reason: str | None = None
