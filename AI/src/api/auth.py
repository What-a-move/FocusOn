import re
import secrets

from fastapi import HTTPException, Request, Security
from fastapi.routing import APIRoute
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

bearer = HTTPBearer(auto_error=False, scheme_name="BackendServiceKey")
MAX_INTERNAL_REQUEST_BYTES = 131_072
_TRACE_ID_RE = re.compile(r"[A-Za-z0-9-]{8,64}")


def normalize_trace_id(raw: str | None) -> str | None:
    """Backend sends [A-Za-z0-9-]{8,64}; drop anything else rather than logging it."""
    if not raw:
        return None
    return raw if _TRACE_ID_RE.fullmatch(raw) else None


def require_backend(request: Request,
                    credentials: HTTPAuthorizationCredentials | None = Security(bearer)) -> None:
    key = request.app.state.backend_api_key
    if credentials is None or not secrets.compare_digest(credentials.credentials.encode(), key.encode()):
        raise HTTPException(401, "UNAUTHORIZED", headers={"WWW-Authenticate": "Bearer"})


class BackendAuthenticatedRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def authenticate_request(request: Request):
            # FastAPI parses a typed body before resolving route dependencies.
            require_backend(request, await bearer(request))
            content_length = request.headers.get("content-length")
            if content_length is not None:
                try:
                    if int(content_length) > MAX_INTERNAL_REQUEST_BYTES:
                        raise HTTPException(413, "PAYLOAD_TOO_LARGE")
                except ValueError:
                    pass
            body = await request.body()
            if len(body) > MAX_INTERNAL_REQUEST_BYTES:
                raise HTTPException(413, "PAYLOAD_TOO_LARGE")
            return await handler(request)

        return authenticate_request
