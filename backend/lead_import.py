import csv
import hashlib
import io
import json
from urllib.parse import parse_qs
from uuid import UUID


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


MAX_BYTES = 16 * 1024 * 1024
csv.field_size_limit(MAX_BYTES)


def read_body(environ, content_type):
    if environ.get("CONTENT_TYPE", "").split(";")[0].strip() != content_type:
        raise ApiError(415, f"Expected {content_type}.")
    try:
        length = int(environ.get("CONTENT_LENGTH", ""))
    except ValueError:
        raise ApiError(411, "Missing request length.") from None
    if length > MAX_BYTES:
        raise ApiError(413, "Files up to 16 MiB are supported.")
    if length <= 0:
        raise ApiError(400, "The request was empty.")
    return environ["wsgi.input"].read(length)


def parse_csv(raw):
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ApiError(422, "Save this CSV as UTF-8 and upload it again.") from None
    if "\x00" in text:
        raise ApiError(422, "The CSV contains a null character.")
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    try:
        headers = next(reader, [])
        if not headers:
            raise ApiError(422, "The CSV needs a header row.")
        if len(headers) > 1593:
            raise ApiError(422, "This CSV exceeds the database column limit.")
        rows = []
        for row in reader:
            if not row:  # A blank physical line is not a CSV record.
                continue
            if len(row) > len(headers):
                raise ApiError(422, f"Line {reader.line_num} has more cells than the header.")
            # PostgreSQL reads absent trailing positions as NULL.
            rows.append(row)
    except csv.Error as exc:
        raise ApiError(422, f"Invalid CSV near line {reader.line_num}: {exc}") from None
    return headers, rows


def handle_leads(environ, campaign_id, owner, rpc):
    params = {"p_campaign": campaign_id, "p_owner": owner}
    method = environ["REQUEST_METHOD"]
    if method == "GET":
        try:
            after = int(parse_qs(environ.get("QUERY_STRING", "")).get("after", ["0"])[0])
            if not 0 <= after < 2**63:
                raise ValueError
        except ValueError:
            raise ApiError(400, "Invalid page cursor.") from None
        return 200, rpc("read_campaign_leads", dict(params, p_after=after))
    if method == "POST":
        try:
            upload = str(UUID(environ.get("HTTP_X_UPLOAD_ID", "")))
        except ValueError:
            raise ApiError(400, "Missing or invalid upload ID.") from None
        raw = read_body(environ, "text/csv")
        headers, rows = parse_csv(raw)
        rpc("upload_campaign_leads", dict(params, p_import=upload, p_headers=headers, p_rows=rows,
                                         p_fingerprint=hashlib.sha256(raw).hexdigest()))
        return 201, {"saved": len(rows)}
    if method == "PATCH":
        try:
            edits = json.loads(read_body(environ, "application/json"))
            changes, removed = edits["changes"], edits["delete"]
            if not isinstance(changes, list) or not isinstance(removed, list):
                raise ValueError
            for c in changes:
                if not isinstance(c, dict) or set(c) - {"id","values","verified","status"}:
                    raise ValueError
                if "status" in c and c["status"] not in ("default","interested","negative","unsubscribed"):
                    raise ValueError
                if "verified" in c and type(c["verified"]) is not bool:
                    raise ValueError
                if not isinstance(c.get("values", {}), dict) or not all(
                        isinstance(v,str) for v in c.get("values", {}).values()):
                    raise ValueError
            if any(not isinstance(i,str) or not i.isascii() or not i.isdigit() or len(i)>19
                   for i in [c["id"] for c in changes] + removed):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise ApiError(400, "Invalid lead changes.") from None
        rpc("change_campaign_leads", dict(params, p_changes=changes, p_delete=removed))
        return 200, {"saved": True}
    raise ApiError(405, "Use GET, POST, or PATCH for campaign leads.")
