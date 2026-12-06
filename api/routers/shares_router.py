"""Read-only emergency contact viewer. Bearer possession grants location access only."""

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from api.database import get_db
from api.services.live_share import get_shared_location
from config import BASE_DIR

router = APIRouter(tags=["Live location sharing"])
bearer = HTTPBearer(auto_error=False)
PRIVACY_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                   "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow"}


@router.get("/track", include_in_schema=False)
def tracking_viewer():
    return FileResponse(BASE_DIR / "web" / "track.html", headers=PRIVACY_HEADERS)


@router.get("/api/shares/location")
def shared_location(response: Response, credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
                    db: Session = Depends(get_db)):
    response.headers.update(PRIVACY_HEADERS)
    if not credentials:
        raise HTTPException(401, "A live-location link is required", headers=PRIVACY_HEADERS)
    return get_shared_location(db, credentials.credentials)
