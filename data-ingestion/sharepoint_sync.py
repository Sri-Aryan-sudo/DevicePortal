"""Poll a SharePoint Online folder (via Microsoft Graph) and ingest new/changed CSVs.

Run once:      python sharepoint_sync.py --once
Run as daemon: python sharepoint_sync.py            (polls every SHAREPOINT_POLL_MINUTES)

Only read access is needed (Graph application permission Sites.Selected with
read role on the target site, or Files.Read.All). Files are never moved or
modified in SharePoint; processed versions are tracked in the
sharepoint_ingestion_log table.
"""
import argparse
import logging
import os
import tempfile
import time
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parent / '.env')

import msal
import psycopg2
import requests

from ingest import DB_CONFIG, run_ingestion

GRAPH = "https://graph.microsoft.com/v1.0"
MAX_FILE_SIZE = 50 * 1024 * 1024  # same limit as POST /ingest
ADVISORY_LOCK_ID = 740213  # prevents overlapping runs across processes
REQUEST_TIMEOUT = 60

log = logging.getLogger("sharepoint_sync")


def _env(name, required=True, default=None):
    value = os.environ.get(name, default)
    if required and not value:
        raise RuntimeError(f"Missing required environment variable {name}")
    return value


class GraphClient:
    def __init__(self):
        tenant = _env("SHAREPOINT_TENANT_ID")
        self._app = msal.ConfidentialClientApplication(
            _env("SHAREPOINT_CLIENT_ID"),
            authority=f"https://login.microsoftonline.com/{tenant}",
            client_credential=_env("SHAREPOINT_CLIENT_SECRET"),
        )

    def _headers(self):
        # msal caches the token and refreshes it when it expires
        result = self._app.acquire_token_for_client(scopes=["https://graph.microsoft.com/.default"])
        if "access_token" not in result:
            raise RuntimeError(f"Graph auth failed: {result.get('error_description', result)}")
        return {"Authorization": f"Bearer {result['access_token']}"}

    def get(self, url, **kwargs):
        for attempt in range(4):
            resp = requests.get(url, headers=self._headers(), timeout=REQUEST_TIMEOUT, **kwargs)
            if resp.status_code in (429, 503):
                time.sleep(int(resp.headers.get("Retry-After", 2 ** attempt)))
                continue
            resp.raise_for_status()
            return resp
        resp.raise_for_status()

    def get_json(self, url):
        return self.get(url).json()

    def resolve_drive_id(self):
        host = _env("SHAREPOINT_HOSTNAME")  # e.g. contoso.sharepoint.com
        site_path = _env("SHAREPOINT_SITE_PATH").strip("/")  # e.g. sites/DevicePortal
        site = self.get_json(f"{GRAPH}/sites/{host}:/{site_path}")
        library = _env("SHAREPOINT_LIBRARY", required=False)
        if not library:
            return self.get_json(f"{GRAPH}/sites/{site['id']}/drive")["id"]
        drives = self.get_json(f"{GRAPH}/sites/{site['id']}/drives")["value"]
        for drive in drives:
            if drive["name"].lower() == library.lower():
                return drive["id"]
        raise RuntimeError(f"Document library '{library}' not found on site")

    def list_csv_files(self, drive_id, folder_path):
        """Yield every .csv file under folder_path, recursing into subfolders."""
        folder_path = folder_path.strip("/")
        url = f"{GRAPH}/drives/{drive_id}/root:/{requests.utils.quote(folder_path)}:/children?$top=200"
        while url:
            page = self.get_json(url)
            for item in page["value"]:
                if "folder" in item:
                    yield from self.list_csv_files(drive_id, f"{folder_path}/{item['name']}")
                elif "file" in item and item["name"].lower().endswith(".csv"):
                    item["_path"] = f"{folder_path}/{item['name']}"
                    yield item
            url = page.get("@odata.nextLink")

    def download(self, item, dest):
        # downloadUrl is pre-authenticated, so no bearer token must be sent to it
        resp = requests.get(item["@microsoft.graph.downloadUrl"], stream=True, timeout=REQUEST_TIMEOUT)
        resp.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in resp.iter_content(1024 * 1024):
                f.write(chunk)


def _already_processed(cur, item):
    cur.execute(
        "SELECT etag, status FROM sharepoint_ingestion_log WHERE item_id = %s",
        (item["id"],),
    )
    row = cur.fetchone()
    return row is not None and row[1] == "success" and row[0] == item.get("eTag")


def _record(conn, item, status, result=None, error=None):
    result = result or {}
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO sharepoint_ingestion_log
                (item_id, file_path, etag, last_modified, status, total_rows, valid_rows,
                 inserted, updated, skipped, row_errors, error_message, processed_at)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NOW())
            ON CONFLICT (item_id) DO UPDATE SET
                file_path = EXCLUDED.file_path, etag = EXCLUDED.etag,
                last_modified = EXCLUDED.last_modified, status = EXCLUDED.status,
                total_rows = EXCLUDED.total_rows, valid_rows = EXCLUDED.valid_rows,
                inserted = EXCLUDED.inserted, updated = EXCLUDED.updated,
                skipped = EXCLUDED.skipped, row_errors = EXCLUDED.row_errors,
                error_message = EXCLUDED.error_message, processed_at = NOW()
            """,
            (
                item["id"], item["_path"], item.get("eTag"), item.get("lastModifiedDateTime"), status,
                result.get("total_rows"), result.get("valid_rows"), result.get("inserted"),
                result.get("updated"), result.get("skipped"),
                len(result["errors"]) if "errors" in result else None,
                error,
            ),
        )
    conn.commit()


def sync_once():
    client = GraphClient()
    drive_id = client.resolve_drive_id()
    folder = _env("SHAREPOINT_FOLDER_PATH")

    conn = psycopg2.connect(**DB_CONFIG)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_try_advisory_lock(%s)", (ADVISORY_LOCK_ID,))
            if not cur.fetchone()[0]:
                log.info("Another sync is already running; skipping")
                return
        conn.commit()

        # Oldest first so the most recently modified file wins on conflicting MACs
        items = sorted(client.list_csv_files(drive_id, folder), key=lambda i: i.get("lastModifiedDateTime", ""))
        log.info("Found %d CSV file(s) under '%s'", len(items), folder)

        processed = 0
        for item in items:
            with conn.cursor() as cur:
                if _already_processed(cur, item):
                    continue
            conn.commit()

            if item.get("size", 0) > MAX_FILE_SIZE:
                log.warning("Skipping %s: exceeds 50 MB limit", item["_path"])
                _record(conn, item, "failed", error="File exceeds 50 MB limit")
                continue

            tmp_path = None
            try:
                with tempfile.NamedTemporaryFile(suffix=".csv", delete=False) as tmp:
                    tmp_path = tmp.name
                client.download(item, tmp_path)
                result = run_ingestion(tmp_path)
                _record(conn, item, "success", result=result)
                processed += 1
                log.info(
                    "Ingested %s: inserted=%d updated=%d skipped=%d invalid=%d row_errors=%d",
                    item["_path"], result["inserted"], result["updated"], result["skipped"],
                    result["invalid_rows"], len(result["errors"]),
                )
            except Exception as e:
                conn.rollback()
                log.exception("Failed to ingest %s", item["_path"])
                _record(conn, item, "failed", error=str(e)[:1000])
            finally:
                if tmp_path and os.path.exists(tmp_path):
                    os.remove(tmp_path)

        log.info("Sync complete: %d file(s) ingested", processed)
    finally:
        conn.close()  # also releases the advisory lock


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--once", action="store_true", help="run a single sync and exit")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    if args.once:
        sync_once()
        return

    interval = float(_env("SHAREPOINT_POLL_MINUTES", required=False, default="1440")) * 60
    while True:
        try:
            sync_once()
        except Exception:
            # Keep the daemon alive; the next cycle retries
            log.exception("Sync cycle failed")
        time.sleep(interval)


if __name__ == "__main__":
    main()
