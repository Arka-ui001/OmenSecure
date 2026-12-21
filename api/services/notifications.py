"""Configurable SMS and Emergency Calling provider integrations.

Never hardcodes API keys or fakes successful provider responses.
Actual delivery status is derived strictly from the external provider HTTP response.
"""

from dataclasses import dataclass
import inspect
from typing import Protocol
import httpx

from api.models import NotificationStatus
from api.settings import Settings, get_settings


@dataclass
class DispatchResult:
    provider_name: str
    status: NotificationStatus
    provider_message_id: str | None = None
    error_detail: str | None = None
    retryable: bool = False


class SmsProvider(Protocol):
    def send_sms(self, to_phone: str, message: str) -> DispatchResult: ...


class CallProvider(Protocol):
    def initiate_call(self, to_phone: str, twiml_url: str | None = None) -> DispatchResult: ...


def invoke_sms_provider(
    provider: SmsProvider,
    to_phone: str,
    message: str,
    *,
    idempotency_key: str | None = None,
    status_callback_url: str | None = None,
) -> DispatchResult:
    sig = inspect.signature(provider.send_sms)
    kwargs: dict[str, object] = {}
    if "idempotency_key" in sig.parameters:
        kwargs["idempotency_key"] = idempotency_key
    if "status_callback_url" in sig.parameters:
        kwargs["status_callback_url"] = status_callback_url
    return provider.send_sms(to_phone, message, **kwargs)


def invoke_call_provider(
    provider: CallProvider,
    to_phone: str,
    *,
    twiml_url: str | None = None,
    idempotency_key: str | None = None,
    status_callback_url: str | None = None,
) -> DispatchResult:
    sig = inspect.signature(provider.initiate_call)
    kwargs: dict[str, object] = {}
    if "twiml_url" in sig.parameters and twiml_url is not None:
        kwargs["twiml_url"] = twiml_url
    if "idempotency_key" in sig.parameters:
        kwargs["idempotency_key"] = idempotency_key
    if "status_callback_url" in sig.parameters:
        kwargs["status_callback_url"] = status_callback_url
    return provider.initiate_call(to_phone, **kwargs)


class TwilioSmsProvider:
    def __init__(self, settings: Settings, http_client: httpx.Client | None = None) -> None:
        self.sid = settings.twilio_account_sid
        self.token = settings.twilio_auth_token
        self.from_number = settings.twilio_from_number
        self._client = http_client

    def send_sms(
        self,
        to_phone: str,
        message: str,
        *,
        idempotency_key: str | None = None,
        status_callback_url: str | None = None,
    ) -> DispatchResult:
        if not (self.sid and self.token and self.from_number):
            return DispatchResult(
                provider_name="twilio",
                status=NotificationStatus.NOT_CONFIGURED,
                error_detail="Missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_FROM_NUMBER",
            )

        url = f"https://api.twilio.com/2010-04-01/Accounts/{self.sid}/Messages.json"
        data = {"From": self.from_number, "To": to_phone, "Body": message}
        if status_callback_url:
            data["StatusCallback"] = status_callback_url
        try:
            if self._client is not None:
                resp = self._client.post(url, data=data, auth=(self.sid, self.token), timeout=10.0)
            else:
                with httpx.Client(timeout=10.0) as client:
                    resp = client.post(url, data=data, auth=(self.sid, self.token))

            if resp.status_code in (200, 201):
                body = resp.json()
                twilio_status = str(body.get("status", "")).lower()
                mapped = (
                    NotificationStatus.DELIVERED
                    if twilio_status == "delivered"
                    else NotificationStatus.ACCEPTED
                )
                return DispatchResult(
                    provider_name="twilio",
                    status=mapped,
                    provider_message_id=body.get("sid"),
                )
            return DispatchResult(
                provider_name="twilio",
                status=NotificationStatus.FAILED,
                error_detail=f"Twilio HTTP {resp.status_code}: {resp.text[:300]}",
                retryable=resp.status_code == 429 or resp.status_code >= 500,
            )
        except Exception as exc:
            return DispatchResult(
                provider_name="twilio",
                status=NotificationStatus.FAILED,
                error_detail=f"Twilio request error: {exc}",
                retryable=True,
            )


class WebhookSmsProvider:
    def __init__(self, settings: Settings, http_client: httpx.Client | None = None) -> None:
        self.url = settings.sms_webhook_url
        self.token = settings.sms_webhook_token
        self._client = http_client

    def send_sms(
        self,
        to_phone: str,
        message: str,
        *,
        idempotency_key: str | None = None,
        status_callback_url: str | None = None,
    ) -> DispatchResult:
        if not self.url:
            return DispatchResult(
                provider_name="webhook",
                status=NotificationStatus.NOT_CONFIGURED,
                error_detail="Missing SMS_WEBHOOK_URL configuration",
            )
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        payload: dict[str, str] = {"to": to_phone, "message": message}
        if status_callback_url:
            payload["status_callback_url"] = status_callback_url
        try:
            if self._client is not None:
                resp = self._client.post(self.url, json=payload, headers=headers, timeout=10.0)
            else:
                with httpx.Client(timeout=10.0) as client:
                    resp = client.post(self.url, json=payload, headers=headers)

            if 200 <= resp.status_code < 300:
                msg_id = None
                try:
                    msg_id = resp.json().get("message_id")
                except Exception:
                    pass
                return DispatchResult(
                    provider_name="webhook",
                    status=NotificationStatus.ACCEPTED,
                    provider_message_id=msg_id,
                )
            return DispatchResult(
                provider_name="webhook",
                status=NotificationStatus.FAILED,
                error_detail=f"Webhook HTTP {resp.status_code}: {resp.text[:300]}",
                retryable=resp.status_code == 429 or resp.status_code >= 500,
            )
        except Exception as exc:
            return DispatchResult(
                provider_name="webhook",
                status=NotificationStatus.FAILED,
                error_detail=f"Webhook request error: {exc}",
                retryable=True,
            )


class UnconfiguredSmsProvider:
    def send_sms(self, to_phone: str, message: str) -> DispatchResult:
        return DispatchResult(
            provider_name="unconfigured",
            status=NotificationStatus.NOT_CONFIGURED,
            error_detail="SMS_PROVIDER is not configured; set SMS_PROVIDER and provider credentials in .env",
        )


class TwilioVoiceCallProvider:
    def __init__(self, settings: Settings, http_client: httpx.Client | None = None) -> None:
        self.sid = settings.twilio_account_sid
        self.token = settings.twilio_auth_token
        self.from_number = settings.twilio_from_number
        self.twiml_url = settings.twilio_voice_twiml_url
        self._client = http_client

    def initiate_call(
        self,
        to_phone: str,
        twiml_url: str | None = None,
        *,
        idempotency_key: str | None = None,
        status_callback_url: str | None = None,
    ) -> DispatchResult:
        effective_twiml = twiml_url or self.twiml_url
        if not (self.sid and self.token and self.from_number and effective_twiml):
            return DispatchResult(
                provider_name="twilio_voice",
                status=NotificationStatus.NOT_CONFIGURED,
                error_detail="Missing Twilio Voice credentials or TWILIO_VOICE_TWIML_URL",
            )
        url = f"https://api.twilio.com/2010-04-01/Accounts/{self.sid}/Calls.json"
        data = {"From": self.from_number, "To": to_phone, "Url": effective_twiml}
        if status_callback_url:
            data["StatusCallback"] = status_callback_url
            data["StatusCallbackEvent"] = ["initiated", "ringing", "answered", "completed"]
        try:
            if self._client is not None:
                resp = self._client.post(url, data=data, auth=(self.sid, self.token), timeout=10.0)
            else:
                with httpx.Client(timeout=10.0) as client:
                    resp = client.post(url, data=data, auth=(self.sid, self.token))

            if resp.status_code in (200, 201):
                body = resp.json()
                return DispatchResult(
                    provider_name="twilio_voice",
                    status=NotificationStatus.ACCEPTED,
                    provider_message_id=body.get("sid"),
                )
            return DispatchResult(
                provider_name="twilio_voice",
                status=NotificationStatus.FAILED,
                error_detail=f"Twilio Voice HTTP {resp.status_code}: {resp.text[:300]}",
                retryable=resp.status_code == 429 or resp.status_code >= 500,
            )
        except Exception as exc:
            return DispatchResult(
                provider_name="twilio_voice",
                status=NotificationStatus.FAILED,
                error_detail=f"Twilio Voice request error: {exc}",
                retryable=True,
            )


class DeviceAssistedCallProvider:
    """Browser applications cannot place ordinary phone calls from a user's SIM directly.

    Records that device-authorized calling (via tel: URI) is required on the client.
    """

    def initiate_call(self, to_phone: str, twiml_url: str | None = None) -> DispatchResult:
        return DispatchResult(
            provider_name="device_assisted",
            status=NotificationStatus.DEVICE_ACTION_REQUIRED,
            error_detail=(
                "Direct automated phone calling from a browser session is not active; "
                f"user must authorize device call to {to_phone}."
            ),
        )


def get_sms_provider(settings: Settings | None = None) -> SmsProvider:
    cfg = settings or get_settings()
    if cfg.sms_provider == "twilio":
        return TwilioSmsProvider(cfg)
    if cfg.sms_provider == "webhook":
        return WebhookSmsProvider(cfg)
    return UnconfiguredSmsProvider()


def get_call_provider(settings: Settings | None = None) -> CallProvider:
    cfg = settings or get_settings()
    if cfg.call_provider == "twilio_voice":
        return TwilioVoiceCallProvider(cfg)
    return DeviceAssistedCallProvider()
