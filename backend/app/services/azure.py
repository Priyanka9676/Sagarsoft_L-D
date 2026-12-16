"""Calls to Microsoft (Entra ID / Azure AD): the sign-in code flow and the directory read through Microsoft Graph.
No database and no HTTP errors: callers decide what an AzureError means."""
from __future__ import annotations

import json
from functools import lru_cache
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import jwt

from ..core.config import get_settings

LOGIN_HOST = "https://login.microsoftonline.com"
GRAPH_HOST = "https://graph.microsoft.com"
SIGN_IN_SCOPE = "openid profile email"
TIMEOUT_SECONDS = 30
USERS_QUERY = {
    "$select": "id,displayName,givenName,surname,mail,userPrincipalName,employeeId,jobTitle,department,officeLocation,"
               "mobilePhone,accountEnabled,userType",
    "$expand": "manager($select=id,mail,userPrincipalName)",
    "$top": "999",
}


class AzureError(Exception):
    """Microsoft could not be reached or refused the request. `code` is Microsoft's own error code, if it sent one."""

    def __init__(self, message: str, *, status: int | None = None, code: str | None = None):
        super().__init__(message)
        self.status, self.code = status, code


def is_configured() -> bool:
    s = get_settings()
    return bool(s.azure_directory_id and s.azure_client_id and s.azure_client_secret)


def _endpoint(path: str) -> str:
    return f"{LOGIN_HOST}/{get_settings().azure_directory_id}/{path}"


def _call(url: str, *, form: dict | None = None, token: str | None = None) -> dict:
    request = Request(url, data=urlencode(form).encode() if form else None)
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.load(response)
    except HTTPError as e:
        try:
            body = json.load(e)
        except ValueError:
            body = {}
        error = body.get("error")
        code = error.get("code") if isinstance(error, dict) else error
        raise AzureError(f"Microsoft answered {e.code} {code or ''}".strip(), status=e.code, code=code) from None
    except (URLError, OSError, ValueError):
        raise AzureError("Microsoft could not be reached") from None


def _token(form: dict) -> dict:
    s = get_settings()
    return _call(_endpoint("oauth2/v2.0/token"), form={"client_id": s.azure_client_id, "client_secret": s.azure_client_secret, **form})


def authorize_url(*, state: str, nonce: str, code_challenge: str) -> str:
    s = get_settings()
    return _endpoint("oauth2/v2.0/authorize") + "?" + urlencode({
        "client_id": s.azure_client_id, "response_type": "code", "redirect_uri": s.azure_redirect_uri,
        "response_mode": "query", "scope": SIGN_IN_SCOPE, "state": state, "nonce": nonce,
        "code_challenge": code_challenge, "code_challenge_method": "S256", "prompt": "select_account",
    })


@lru_cache
def _signing_keys(directory_id: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{LOGIN_HOST}/{directory_id}/discovery/v2.0/keys", timeout=TIMEOUT_SECONDS)


def verify_id_token(id_token: str, nonce: str) -> dict:
    """The claims of an ID token Microsoft signed for this app and this organisation, for the sign-in that sent `nonce`."""
    s = get_settings()
    try:
        key = _signing_keys(s.azure_directory_id).get_signing_key_from_jwt(id_token).key
        claims = jwt.decode(
            id_token, key, algorithms=["RS256"], audience=s.azure_client_id,
            issuer=f"{LOGIN_HOST}/{s.azure_directory_id}/v2.0", options={"require": ["exp", "iat", "aud", "iss"]}, leeway=60,
        )
    except jwt.PyJWTError:
        raise AzureError("The Microsoft sign-in token is not valid") from None
    if claims.get("nonce") != nonce or claims.get("tid") != s.azure_directory_id:
        raise AzureError("The Microsoft sign-in token is for another sign-in")
    return claims


def redeem_code(code: str, *, code_verifier: str, nonce: str) -> dict:
    """The authorization code from the callback exchanged for the verified claims of who signed in."""
    answer = _token({
        "grant_type": "authorization_code", "code": code, "redirect_uri": get_settings().azure_redirect_uri,
        "code_verifier": code_verifier, "scope": SIGN_IN_SCOPE,
    })
    return verify_id_token(answer.get("id_token") or "", nonce)


def directory_users() -> list[dict]:
    """Every user account of the Azure directory. Needs the application permission User.Read.All, admin consented."""
    token = _token({"grant_type": "client_credentials", "scope": f"{GRAPH_HOST}/.default"})["access_token"]
    url: str | None = f"{GRAPH_HOST}/v1.0/users?" + urlencode(USERS_QUERY)
    found: list[dict] = []
    while url:
        if not url.startswith(f"{GRAPH_HOST}/"):  # the token must never be sent anywhere else
            raise AzureError("Microsoft Graph returned an unexpected next page address")
        page = _call(url, token=token)
        found += page.get("value", [])
        url = page.get("@odata.nextLink")
    return found
