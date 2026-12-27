"""TX Suite integrations: NS books, CS knowledge bases, VN, Audio Studio."""

from __future__ import annotations

import concurrent.futures
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response

from ..models import CsContextRequest, NsBookContextRequest, ServiceEndpointsRequest, SingleServiceRequest
from ..security import _http_get_json_loopback, validate_loopback_url
from ..suite import default_suite_endpoints, normalize_as_songs
from ..media import _detect_audio_mime, _range_response, _resolve_as_target_url
from .. import config as cfg


def build_router(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> APIRouter:
    router = APIRouter()

    @router.post("/api/integrations/status")
    def api_integrations_status(req: ServiceEndpointsRequest) -> JSONResponse:
        defaults = default_suite_endpoints()
        urls = {
            "portal": (req.portalUrl or defaults["portalUrl"]).strip().rstrip("/"),
            "ns": (req.nsUrl or defaults["nsUrl"]).strip().rstrip("/"),
            "vn": (req.vnUrl or defaults["vnUrl"]).strip().rstrip("/"),
            "as": (req.asUrl or defaults["asUrl"]).strip().rstrip("/"),
            "cs": (req.csUrl or defaults["csUrl"]).strip().rstrip("/"),
        }
        probes = {
            "portal": (urls["portal"], "/api/overview"),
            "ns": (urls["ns"], "/api/books"),
            "vn": (urls["vn"], "/api/books"),
            "as": (urls["as"], "/api/songs"),
            "cs": (urls["cs"], "/api/system"),
        }
        results: dict[str, Any] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            futs = {
                key: pool.submit(_http_get_json_loopback, base, path, 1.8)
                for key, (base, path) in probes.items()
            }
            for key, fut in futs.items():
                ok, data, err = fut.result()
                count = 0
                if ok and isinstance(data, dict):
                    if key == "ns":
                        count = len(data.get("books") or [])
                    elif key == "vn":
                        count = len(data.get("books") or [])
                    elif key == "as":
                        count = len(data.get("songs") or [])
                    elif key == "portal":
                        count = len(data.get("works") or data.get("books") or [])
                results[key] = {
                    "online": ok,
                    "url": urls[key],
                    "count": count,
                    "error": "" if ok else err,
                }
        return JSONResponse({"ok": True, "services": results})

    @router.post("/api/integrations/ns-books")
    def api_integrations_ns_books(req: SingleServiceRequest) -> JSONResponse:
        ok, data, err = _http_get_json_loopback(req.baseUrl, "/api/books", 2.5)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "books": [], "error": err})
        books = list((data or {}).get("books") or []) if isinstance(data, dict) else []
        brief = [
            {
                "id": str(b.get("id") or ""),
                "name": str(b.get("name") or b.get("id") or ""),
                "lang": str(b.get("lang") or "zh-TW"),
                "chaptersWritten": int(b.get("chapters_written") or 0),
                "chaptersPlanned": int(b.get("chapters_planned") or 0),
                "chars": int(b.get("chars") or 0),
                "isBook": bool(b.get("is_book", True)),
            }
            for b in books
            if isinstance(b, dict)
        ]
        return JSONResponse({"ok": True, "online": True, "books": brief})

    @router.post("/api/integrations/ns-book-context")
    def api_integrations_ns_book_context(req: NsBookContextRequest) -> JSONResponse:
        clean_base = validate_loopback_url(req.baseUrl)
        book_id = urllib.parse.quote(req.bookId.strip(), safe="")
        if not book_id:
            return JSONResponse({"ok": False, "error": "缺少 bookId"}, status_code=400)

        sections: list[str] = []
        sources: list[str] = []

        def _collect_text(obj: Any, depth: int = 0) -> list[str]:
            if depth > 4 or obj is None:
                return []
            if isinstance(obj, str):
                s = obj.strip()
                return [s] if len(s) >= 8 else []
            if isinstance(obj, list):
                out: list[str] = []
                for item in obj[:25]:
                    out.extend(_collect_text(item, depth + 1))
                return out
            if isinstance(obj, dict):
                out: list[str] = []
                for k, v in obj.items():
                    if k in {"content", "text", "body", "summary", "markdown", "story_core", "world", "factions", "characters", "outline", "book", "title", "name", "items", "files", "tabs"}:
                        if isinstance(v, str) and v.strip():
                            out.append(f"[{k}] {v.strip()}")
                        else:
                            out.extend(_collect_text(v, depth + 1))
                return out
            return []

        for label, path in [
            ("書籍總覽", f"/api/books/{book_id}/overview"),
            ("設定集（Bible）", f"/api/books/{book_id}/bible"),
            ("故事大綱（Outline）", f"/api/books/{book_id}/outline"),
        ]:
            ok, data, _ = _http_get_json_loopback(clean_base, path, 3.0)
            if ok and data is not None:
                chunks = _collect_text(data)
                if chunks:
                    sources.append(label)
                    sections.append(f"### {label}\n" + "\n".join(chunks[:30]))

        combined = "\n\n".join(sections)[:6000]
        if not combined:
            return JSONResponse(
                {
                    "ok": False,
                    "context": "",
                    "sources": [],
                    "error": "已連線至 NS，但未能讀取到該書的 bible/outline 文字內容（請確認書籍已建立設定或大綱）。",
                }
            )
        return JSONResponse({"ok": True, "context": combined, "sources": sources, "error": ""})

    @router.post("/api/integrations/cs-kbs")
    def api_integrations_cs_kbs(req: SingleServiceRequest) -> JSONResponse:
        ok, data, err = _http_get_json_loopback(req.baseUrl, "/api/kb", 3.0)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "kbs": [], "error": err})
        raw_items = data.get("items") if isinstance(data, dict) else data
        if not isinstance(raw_items, list):
            raw_items = []
        kbs: list[dict[str, Any]] = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            kb_id = str(item.get("id") or "").strip()
            if not kb_id:
                continue
            stats = item.get("stats") if isinstance(item.get("stats"), dict) else {}
            files = item.get("files") if isinstance(item.get("files"), list) else []
            kbs.append(
                {
                    "id": kb_id,
                    "name": str(item.get("name") or kb_id),
                    "description": str(item.get("description") or ""),
                    "filesCount": int(stats.get("files") or len(files) or 0),
                    "chunksCount": int(stats.get("chunks") or 0),
                }
            )
        return JSONResponse({"ok": True, "online": True, "kbs": kbs, "error": ""})

    @router.post("/api/integrations/cs-context")
    def api_integrations_cs_context(req: CsContextRequest) -> JSONResponse:
        clean_base = validate_loopback_url(req.baseUrl)
        query = req.query.strip()
        kb_id = (req.kbId or req.collection or "").strip()
        limit = max(4, min(40, int(req.limit or 16)))

        sections: list[str] = []
        sources: list[str] = []
        seen_texts: set[str] = set()

        def _is_substantial_chunk(text: str) -> bool:
            s = text.strip()
            if len(s) < 28:
                return False
            # Skip pure markdown headings like "## 歷史記載" or "## 参考文献"
            non_heading = [ln for ln in s.splitlines() if ln.strip() and not ln.strip().startswith("#")]
            return len("".join(non_heading)) >= 20

        def _append_entries(label: str, entries: list[dict[str, Any]], max_items: int = 16) -> int:
            added: list[str] = []
            fallback: list[str] = []
            # Diversify across source files when loading chunks
            per_file: dict[str, int] = {}
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                text = str(entry.get("text") or entry.get("content") or entry.get("snippet") or "").strip()
                if not text:
                    continue
                sig = text[:120]
                if sig in seen_texts:
                    continue
                title = str(entry.get("title") or entry.get("source") or entry.get("kb_name") or "").strip()
                kb_name = str(entry.get("kb_name") or "").strip()
                head = f"[{kb_name} / {title}]" if kb_name and title else (f"[{title}]" if title else "")
                formatted = f"{head}\n{text}" if head else text
                file_key = title.split("›")[0].strip() if "›" in title else title
                if _is_substantial_chunk(text):
                    if file_key and per_file.get(file_key, 0) >= 4:
                        fallback.append(formatted)
                        continue
                    seen_texts.add(sig)
                    if file_key:
                        per_file[file_key] = per_file.get(file_key, 0) + 1
                    added.append(formatted)
                    if len(added) >= max_items:
                        break
                elif len(text) >= 8:
                    fallback.append(formatted)

            if len(added) < 3 and fallback:
                for fb in fallback:
                    if len(added) >= max_items:
                        break
                    added.append(fb)

            if added:
                sources.append(label)
                sections.append(f"### {label}\n" + "\n\n".join(added))
            return len(added)

        # Fetch KB list once so we can resolve KB names (e.g. user typed "明末" without picking dropdown)
        kb_items: list[dict[str, Any]] = []
        kb_ok, kb_data, _ = _http_get_json_loopback(clean_base, "/api/kb", 2.5)
        if kb_ok and isinstance(kb_data, dict) and isinstance(kb_data.get("items"), list):
            kb_items = [x for x in kb_data["items"] if isinstance(x, dict)]

        matched_kb: dict[str, Any] | None = None
        if kb_id:
            matched_kb = next((k for k in kb_items if str(k.get("id") or "") == kb_id), None)
        elif query and kb_items:
            q_lower = query.lower()
            matched_kb = next(
                (k for k in kb_items if str(k.get("name") or "").strip().lower() == q_lower),
                None,
            ) or next(
                (
                    k
                    for k in kb_items
                    if q_lower in str(k.get("name") or "").strip().lower()
                    and int((k.get("stats") or {}).get("chunks") or 0) > 0
                ),
                None,
            )
            if matched_kb:
                kb_id = str(matched_kb.get("id") or "")

        kb_label = str(matched_kb.get("name") or kb_id) if matched_kb else (kb_id or "全部知識庫")
        q_enc = urllib.parse.quote(query, safe="")
        id_enc = urllib.parse.quote(kb_id, safe="")

        if kb_id:
            # 1. If user gave a keyword different from just the KB name, run targeted search first
            is_just_kb_name = bool(
                matched_kb and query and query.lower() == str(matched_kb.get("name") or "").strip().lower()
            )
            if query and not is_just_kb_name:
                ok_s, data_s, _ = _http_get_json_loopback(
                    clean_base, f"/api/kb/search?q={q_enc}&ids={id_enc}&k={limit}", 3.0
                )
                if ok_s and isinstance(data_s, dict) and isinstance(data_s.get("hits"), list):
                    _append_entries(f"CS 知識庫「{kb_label}」檢索：{query}", data_s["hits"], max_items=limit)

            # 2. Load representative chunks directly from the selected KB (especially when query is empty or matched KB name)
            if len("\n\n".join(sections)) < 3500:
                chunk_path = f"/api/kb/{id_enc}/chunks?limit=40"
                if query and not is_just_kb_name:
                    chunk_path += f"&q={q_enc}"
                ok_c, data_c, _ = _http_get_json_loopback(clean_base, chunk_path, 3.0)
                items_c = data_c.get("items") if isinstance(data_c, dict) else []
                if ok_c and isinstance(items_c, list) and items_c:
                    _append_entries(f"CS 知識庫「{kb_label}」段落內容", items_c, max_items=limit)
                elif query and not is_just_kb_name:
                    # Fallback to general chunks of this KB if keyword substring didn't match chunk filter
                    ok_c2, data_c2, _ = _http_get_json_loopback(
                        clean_base, f"/api/kb/{id_enc}/chunks?limit=30", 3.0
                    )
                    items_c2 = data_c2.get("items") if isinstance(data_c2, dict) else []
                    if ok_c2 and isinstance(items_c2, list) and items_c2:
                        _append_entries(f"CS 知識庫「{kb_label}」精選段落", items_c2, max_items=12)
        elif query:
            # Cross-KB full-text / vector search
            ok_s, data_s, _ = _http_get_json_loopback(
                clean_base, f"/api/kb/search?q={q_enc}&k={limit}", 3.0
            )
            if ok_s and isinstance(data_s, dict) and isinstance(data_s.get("hits"), list):
                _append_entries(f"CS 跨知識庫檢索：{query}", data_s["hits"], max_items=limit)
        else:
            if not kb_ok:
                return JSONResponse(
                    {
                        "ok": False,
                        "context": "",
                        "sources": [],
                        "error": "無法連線至 CS 服務（請確認 Chat Studio 已啟動於 :8020）。",
                    }
                )
            return JSONResponse(
                {
                    "ok": False,
                    "context": "",
                    "sources": [],
                    "error": "請先從下拉選單選擇一個 CS 知識庫（如「明末」），或輸入檢索關鍵字。",
                }
            )

        combined = "\n\n".join(sections)[:6500]
        if not combined:
            return JSONResponse(
                {
                    "ok": False,
                    "context": "",
                    "sources": [],
                    "error": (
                        f"在 CS 知識庫「{kb_label}」中未找到已索引內容（請確認該知識庫在 CS 中已完成建立索引）。"
                        if kb_ok
                        else "未從 CS 服務讀取到知識庫內容（請確認 CS 已啟動於 :8020 或改掛載 NS 書庫／貼入本地知識庫）。"
                    ),
                }
            )
        return JSONResponse({"ok": True, "context": combined, "sources": sources, "error": ""})

    @router.post("/api/integrations/vn-books")
    def api_integrations_vn_books(req: SingleServiceRequest) -> JSONResponse:
        ok, data, err = _http_get_json_loopback(req.baseUrl, "/api/books", 2.5)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "books": [], "library": [], "error": err})
        books_raw = list((data or {}).get("books") or []) if isinstance(data, dict) else []
        lib_raw = list((data or {}).get("library") or []) if isinstance(data, dict) else []
        books = [
            {
                "bookId": str(b.get("book_id") or ""),
                "displayName": str(b.get("display_name") or b.get("book_id") or ""),
                "sourceDir": str(b.get("source_dir") or ""),
                "chapters": int(b.get("chapters") or 0),
                "reviewed": int(b.get("reviewed") or 0),
            }
            for b in books_raw
            if isinstance(b, dict)
        ]
        library = [
            {
                "dirName": str(l.get("dir_name") or ""),
                "visualCards": int(l.get("visual_cards") or 0),
            }
            for l in lib_raw
            if isinstance(l, dict)
        ]
        return JSONResponse({"ok": True, "online": True, "books": books, "library": library})

    @router.post("/api/integrations/as-songs")
    def api_integrations_as_songs(req: SingleServiceRequest) -> JSONResponse:
        clean_base = validate_loopback_url(req.baseUrl)
        ok, data, err = _http_get_json_loopback(clean_base, "/api/songs", 2.5)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "songs": [], "error": err})
        songs = normalize_as_songs(data, clean_base)
        return JSONResponse({"ok": True, "online": True, "songs": songs})

    @router.get("/api/integrations/as-audio")
    def api_integrations_as_audio(
        request: Request,
        base: str = Query(...),
        path: str = Query(...),
    ) -> Response:
        target = _resolve_as_target_url(base, path)
        range_hdr = request.headers.get("range")
        req_headers = {"Range": range_hdr} if range_hdr else {}
        upstream_req = urllib.request.Request(target, headers=req_headers)
        try:
            with urllib.request.urlopen(upstream_req, timeout=20.0) as resp:
                content = resp.read()
                upstream_status = getattr(resp, "status", 200) or 200
                ctype = _detect_audio_mime(content, target, resp.headers.get("Content-Type"))
                out_headers = {"Accept-Ranges": "bytes"}
                if upstream_status == 206:
                    cr = resp.headers.get("Content-Range")
                    if cr:
                        out_headers["Content-Range"] = cr
                    return Response(content=content, status_code=206, media_type=ctype, headers=out_headers)

                # Upstream returned the full file: slice locally so HTMLAudioElement can seek.
                return _range_response(request, content, ctype)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Audio Studio stream unavailable: {exc}") from exc

    return router
