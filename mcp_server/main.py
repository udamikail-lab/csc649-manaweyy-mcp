"""Read-only Manaweyy DOC metadata search MCP server."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import ssl
import time
from typing import Any

import anyio
import pymysql
from dotenv import load_dotenv
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp_types import ToolAnnotations
from court_search import court_search_conditions

load_dotenv()

MCP_SERVER_URL = os.environ.get("MCP_SERVER_URL", "").rstrip("/")
MCP_AUTH_ISSUER_URL = os.environ.get("MCP_AUTH_ISSUER_URL", "").rstrip("/")
MCP_SHARED_SECRET = os.environ.get("MANAWEYY_MCP_SHARED_SECRET", "")
if not MCP_SHARED_SECRET:
    raise RuntimeError("Missing required environment variable: MANAWEYY_MCP_SHARED_SECRET")


def _decode_base64url(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


class SignedWorkspaceTokenVerifier(TokenVerifier):
    """Validates short-lived workspace-scoped tokens signed by the PHP app."""

    def __init__(self, secret: str, audience: str) -> None:
        self.secret = secret.encode("utf-8")
        self.audience = audience.rstrip("/")

    async def verify_token(self, token: str) -> AccessToken | None:
        try:
            encoded_payload, encoded_signature = token.split(".", 1)
            expected = hmac.new(self.secret, encoded_payload.encode("ascii"), hashlib.sha256).digest()
            supplied = _decode_base64url(encoded_signature)
            if not hmac.compare_digest(expected, supplied):
                return None

            claims = json.loads(_decode_base64url(encoded_payload))
            expires_at = int(claims.get("exp", 0))
            workspace_id = int(claims.get("workspace_id", 0))
            user_id = int(claims.get("user_id", 0))
            if expires_at <= int(time.time()) or workspace_id <= 0 or user_id <= 0:
                return None
            if str(claims.get("aud", "")).rstrip("/") != self.audience:
                return None

            return AccessToken(
                token=token,
                client_id="manaweyy-web",
                subject=str(user_id),
                scopes=["files:read"],
                resource=self.audience,
                expires_at=expires_at,
                claims={"workspace_id": workspace_id, "user_id": user_id},
            )
        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
            return None


def _required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def _database_tls() -> ssl.SSLContext | None:
    ca_path = os.environ.get('DB_SSL_CA', '').strip()
    return ssl.create_default_context(cafile=ca_path) if ca_path else None


def _search_files_sync(workspace_id: int, query: str, limit: int, scope: str = "all") -> list[dict[str, Any]]:
    stop_words = {
        "a", "an", "and", "are", "at", "can", "find", "file", "files", "for", "have", "i", "in",
        "is", "look", "me", "of", "on", "please", "show", "the", "to", "want", "what", "where", "which",
        "case", "cases", "matter", "matters", "document", "documents", "related",
        "about", "code", "court", "date", "docket", "filed", "filing", "has", "held", "holder", "holding",
        "location", "metadata", "name", "nature", "number", "suit", "tag", "tags", "type", "stored", "search", "who",
        "client", "reference", "ref", "firm", "practice", "area", "law", "tribunal", "id", "no",
        "status", "current", "borrowed", "am", "need", "work", "working", "currently", "should",
        "help", "recommend", "recommended", "recommendation", "suggest", "suitable", "review",
    }
    if scope == "court":
        term_groups, court_parameters = court_search_conditions(query)
        if not term_groups:
            return []
        parameters: list[Any] = [workspace_id, *court_parameters]
    else:
        terms = [term for term in re.findall(r"[\w-]{2,}", query, flags=re.UNICODE) if term.casefold() not in stop_words]
        terms = list(dict.fromkeys(terms))[:8]
        if not terms:
            return []

        match_fields = [
            "f.file_name", "f.description", "f.status", "l.location_name", "p.location_name",
            "g.location_name", "u.username", "f.firm_matter_id", "f.matter_code", "f.client_reference", "f.court_case_number",
            "f.case_name", "COALESCE(c.court_name, f.court_name)",
            "f.filing_date", "f.nature_of_suit", "f.document_type", "f.tags",
        ]
        if scope == "case_type":
            match_fields = ["f.nature_of_suit"]
        elif scope != "all":
            raise ValueError("Unsupported search scope")
        term_groups: list[str] = []
        parameters: list[Any] = [workspace_id]
        for term in terms:
            if scope == "case_type" and term.casefold() in ("disability", "disabilities"):
                term = "disabilit"
            escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped.lower()}%"
            term_groups.append("(" + " OR ".join(f"LOWER({field}) LIKE %s" for field in match_fields) + ")")
            parameters.extend([pattern] * len(match_fields))

    sql = f"""
        SELECT
            f.file_name,
            LEFT(f.description, 500) AS description,
            f.firm_matter_id,
            f.client_reference,
            f.court_case_number,
            f.matter_code AS legacy_matter_code,
            f.case_name,
            COALESCE(c.court_name, f.court_name) AS court_name,
            f.court_id,
            f.filing_date,
            f.nature_of_suit,
            f.document_type,
            f.tags,
            f.status,
            CASE
                WHEN l.location_id IS NULL THEN NULL
                ELSE CONCAT_WS(' / ', g.location_name, p.location_name, l.location_name)
            END AS recorded_location,
            CASE WHEN f.status = 'Borrowed' THEN u.username ELSE NULL END AS current_holder
        FROM files f
        LEFT JOIN courts c ON c.court_id = f.court_id
        LEFT JOIN locations l
            ON l.location_id = f.location_id AND l.workspace_id = f.workspace_id
        LEFT JOIN locations p
            ON p.location_id = l.parent_location_id AND p.workspace_id = f.workspace_id
        LEFT JOIN locations g
            ON g.location_id = p.parent_location_id AND g.workspace_id = f.workspace_id
        LEFT JOIN users u ON u.user_id = f.borrowed_by
        WHERE f.workspace_id = %s
          AND ({" AND ".join(term_groups)})
        ORDER BY f.file_name ASC
        LIMIT %s
    """
    parameters.append(max(1, min(int(limit), 25)))

    connection = pymysql.connect(
        host=_required_env("DB_HOST"),
        port=int(os.environ.get("DB_PORT", "3306")),
        user=_required_env("DB_USER"),
        password=_required_env("DB_PASSWORD"),
        database=_required_env("DB_NAME"),
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=True,
        connect_timeout=8,
        read_timeout=15,
        write_timeout=8,
        ssl=_database_tls(),
    )
    try:
        with connection.cursor() as cursor:
            if os.environ.get("DB_READ_ONLY_TRANSACTION", "1") != "0":
                cursor.execute("START TRANSACTION READ ONLY")
            cursor.execute(sql, parameters)
            rows = cursor.fetchall()
        connection.rollback()
        return rows
    finally:
        connection.close()


def _get_file_status_sync(workspace_id: int, file_reference: str) -> list[dict[str, Any]]:
    sql = """
        SELECT
            f.file_name,
            f.firm_matter_id,
            f.client_reference,
            f.court_case_number,
            f.matter_code AS legacy_matter_code,
            f.case_name,
            COALESCE(c.court_name, f.court_name) AS court_name,
            f.court_id,
            f.document_type,
            f.status,
            CASE
                WHEN l.location_id IS NULL THEN NULL
                ELSE CONCAT_WS(' / ', g.location_name, p.location_name, l.location_name)
            END AS recorded_location,
            CASE WHEN f.status = 'Borrowed' THEN u.username ELSE NULL END AS current_holder
        FROM files f
        LEFT JOIN courts c ON c.court_id = f.court_id
        LEFT JOIN locations l
            ON l.location_id = f.location_id AND l.workspace_id = f.workspace_id
        LEFT JOIN locations p
            ON p.location_id = l.parent_location_id AND p.workspace_id = f.workspace_id
        LEFT JOIN locations g
            ON g.location_id = p.parent_location_id AND g.workspace_id = f.workspace_id
        LEFT JOIN users u ON u.user_id = f.borrowed_by
        WHERE f.workspace_id = %s
          AND (
              f.qr_code = %s OR f.firm_matter_id = %s OR f.client_reference = %s
              OR f.court_case_number = %s OR f.matter_code = %s OR f.file_name = %s
          )
        ORDER BY f.file_name ASC
        LIMIT 10
    """
    connection = pymysql.connect(
        host=_required_env("DB_HOST"),
        port=int(os.environ.get("DB_PORT", "3306")),
        user=_required_env("DB_USER"),
        password=_required_env("DB_PASSWORD"),
        database=_required_env("DB_NAME"),
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=True,
        connect_timeout=8,
        read_timeout=15,
        write_timeout=8,
        ssl=_database_tls(),
    )
    try:
        with connection.cursor() as cursor:
            if os.environ.get("DB_READ_ONLY_TRANSACTION", "1") != "0":
                cursor.execute("START TRANSACTION READ ONLY")
            cursor.execute(sql, [workspace_id, *([file_reference] * 6)])
            rows = cursor.fetchall()
        connection.rollback()
        return rows
    finally:
        connection.close()


def _authenticated_workspace_id() -> int:
    access_token = get_access_token()
    if not access_token:
        raise RuntimeError("A valid workspace search token is required")

    claims = access_token.claims or {}
    workspace_id = int(claims.get("workspace_id", 0))
    if workspace_id <= 0:
        raise RuntimeError("The signed token has no active workspace")
    return workspace_id


auth_settings = AuthSettings(
    issuer_url=_required_env("MCP_AUTH_ISSUER_URL"),
    resource_server_url=_required_env("MCP_SERVER_URL"),
    validate_token_resource=True,
    required_scopes=["files:read"],
)

server = MCPServer(
    name="manaweyy-file-search",
    title="Manaweyy DOC File Search",
    version="1.0.0",
    description="Read-only law-firm physical file metadata search and status lookup in the caller's active workspace.",
    instructions="Use search_file_metadata to discover matching records and get_file_status for a specific file reference. Both tools are read-only, workspace-scoped and return metadata only. They never read physical document contents or change records.",
    auth=auth_settings,
    token_verifier=SignedWorkspaceTokenVerifier(MCP_SHARED_SECRET, MCP_SERVER_URL),
)


@server.tool(
    name="search_file_metadata",
    description=(
        "Search file metadata in the authenticated user's active workspace. Matches file name, description, "
        "firm matter ID, client reference, court case or docket number, legacy matter code if present, matter title, court/tribunal, case filing date, "
        "practice area/case type, document type, tags, status, recorded location, "
        "and borrower username. Returns matching metadata with recorded location and holder. "
        "Use scope court for any court or tribunal name/place, and case_type for practice categories. "
        "Read-only; never returns physical file contents."
    ),
    annotations=ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False),
)
async def search_file_metadata(query: str, limit: int = 20, scope: str = "all") -> str:
    """Find matching file metadata without accepting a workspace ID from the caller."""
    workspace_id = _authenticated_workspace_id()
    cleaned_query = query.strip()[:180]
    if not cleaned_query:
        return "[]"

    if scope not in ("all", "case_type", "court"):
        raise ValueError("Unsupported search scope")
    rows = await anyio.to_thread.run_sync(_search_files_sync, workspace_id, cleaned_query, limit, scope)
    return json.dumps(rows, ensure_ascii=False, default=str)


@server.tool(
    name="get_file_status",
    description=(
        "Look up the recorded status, physical location and current holder for one file in the authenticated user's "
        "active workspace. Identify the file using its QR ID, firm matter ID, client reference, court case/docket "
        "number, legacy matter code or exact file name. This read-only tool never verifies the physical item or "
        "changes its record."
    ),
    annotations=ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False),
)
async def get_file_status(file_reference: str) -> str:
    """Return the latest recorded file status, location and holder for an exact workspace reference."""
    workspace_id = _authenticated_workspace_id()
    cleaned_reference = file_reference.strip()[:180]
    if not cleaned_reference:
        return "[]"

    rows = await anyio.to_thread.run_sync(_get_file_status_sync, workspace_id, cleaned_reference)
    return json.dumps(rows, ensure_ascii=False, default=str)


async def main() -> None:
    await server.run_streamable_http_async(
        host=os.environ.get("MCP_HOST", "0.0.0.0"),
        port=int(os.environ.get("MCP_PORT", "8000")),
        streamable_http_path="/mcp",
        json_response=True,
        stateless_http=True,
    )


if __name__ == "__main__":
    asyncio.run(main())
