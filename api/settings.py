"""Application settings loaded from environment variables (.env)."""

import os
import secrets
from functools import lru_cache
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    def __init__(self) -> None:
        self.database_url: str = os.getenv(
            "DATABASE_URL",
            "postgresql+psycopg2://postgres:postgres@localhost:5432/omen_secure",
        )
        env_secret = os.getenv("OMEN_JWT_SECRET")
        if env_secret:
            self.jwt_secret_key = env_secret
            self.jwt_ephemeral = False
        else:
            # Ephemeral secret for local dev when env var is unset (never hardcoded)
            self.jwt_secret_key = secrets.token_urlsafe(32)
            self.jwt_ephemeral = True

        self.jwt_algorithm: str = os.getenv("OMEN_JWT_ALGORITHM", "HS256")
        self.jwt_expire_minutes: int = int(os.getenv("OMEN_JWT_EXPIRE_MINUTES", "720"))

        # Safe Journey Monitoring Thresholds
        self.deviation_threshold_meters: float = float(os.getenv("DEVIATION_THRESHOLD_METERS", "80.0"))
        self.max_accepted_gps_accuracy_meters: float = float(
            os.getenv("MAX_ACCEPTED_GPS_ACCURACY_METERS", "50.0")
        )
        self.consecutive_deviation_count: int = int(os.getenv("CONSECUTIVE_DEVIATION_COUNT", "3"))
        self.safety_check_timeout_seconds: int = int(os.getenv("SAFETY_CHECK_TIMEOUT_SECONDS", "60"))
        self.connection_loss_grace_seconds: int = int(os.getenv("CONNECTION_LOSS_GRACE_SECONDS", "90"))
        self.arrival_radius_meters: float = float(os.getenv("ARRIVAL_RADIUS_METERS", "60.0"))
        self.consecutive_arrival_count: int = int(os.getenv("CONSECUTIVE_ARRIVAL_COUNT", "2"))
        self.location_retention_days: int = int(os.getenv("LOCATION_RETENTION_DAYS", "30"))
        self.max_location_age_seconds: int = int(os.getenv("MAX_LOCATION_AGE_SECONDS", "300"))
        self.background_monitor_tick_seconds: int = int(os.getenv("BACKGROUND_MONITOR_TICK_SECONDS", "5"))

        # Adaptive Monitoring Intervals (communicated to client)
        self.moving_interval_seconds: int = int(os.getenv("MOVING_INTERVAL_SECONDS", "5"))
        self.stationary_interval_seconds: int = int(os.getenv("STATIONARY_INTERVAL_SECONDS", "15"))

        # SMS Provider Integration (no hardcoded credentials)
        self.sms_provider: str = os.getenv("SMS_PROVIDER", "unconfigured").strip().lower()
        self.twilio_account_sid: str = os.getenv("TWILIO_ACCOUNT_SID", "")
        self.twilio_auth_token: str = os.getenv("TWILIO_AUTH_TOKEN", "")
        self.twilio_from_number: str = os.getenv("TWILIO_FROM_NUMBER", "")
        self.sms_webhook_url: str = os.getenv("SMS_WEBHOOK_URL", "")
        self.sms_webhook_token: str = os.getenv("SMS_WEBHOOK_TOKEN", "")

        # Emergency Calling Provider Integration
        self.call_provider: str = os.getenv("CALL_PROVIDER", "device_assisted").strip().lower()
        self.twilio_voice_twiml_url: str = os.getenv("TWILIO_VOICE_TWIML_URL", "")

        # Geocoding (Nominatim)
        self.nominatim_user_agent: str = os.getenv(
            "NOMINATIM_USER_AGENT",
            "OMEN-SECURE-SafetyPlatform/1.0 (contact@omensecure.local)",
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
