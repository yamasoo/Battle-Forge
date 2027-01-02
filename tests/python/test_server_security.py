"""Security regression tests for the Studio loopback server and LLM provider manager."""

from __future__ import annotations

import base64
import io
import zipfile

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import llm_providers
import studio_server
from bfstudio import exporting, media, security


@pytest.fixture()
def isolated(tmp_path, monkeypatch):
    """Point config and shared-asset folders at a temp dir so tests never touch real data."""
    monkeypatch.setattr(llm_providers, "STUDIO_DIR", tmp_path / ".studio")
    monkeypatch.setattr(llm_providers, "CONFIG_FILE", tmp_path / ".studio" / "llm_config.json")
    monkeypatch.setattr(studio_server.cfg, "SHARED_ASSETS_DIR", tmp_path / "shared-assets")
    monkeypatch.setattr(llm_providers, "keyring", None)
    return tmp_path


@pytest.fixture()
def client(isolated):
    app = studio_server.create_app()
    return TestClient(app, base_url="http://127.0.0.1:8780")


# --- Host / Origin guard ---------------------------------------------------------------------


def test_rejects_foreign_host_header(client):
    resp = client.get("/api/health", headers={"Host": "evil.example:8780"})
    assert resp.status_code == 400


@pytest.mark.parametrize("host", ["127.0.0.1:8780", "localhost:8780", "[::1]:8780", "localhost"])
def test_accepts_loopback_host_headers(client, host):
    assert client.get("/api/health", headers={"Host": host}).status_code == 200


def test_rejects_cross_origin_post(client):
    resp = client.post("/api/llm/active", json={"providerId": "openai"}, headers={"Origin": "https://evil.example"})
    assert resp.status_code == 403


def test_rejects_null_origin_post(client):
    resp = client.post("/api/llm/active", json={"providerId": "openai"}, headers={"Origin": "null"})
    assert resp.status_code == 403


def test_rejects_cross_site_fetch_metadata(client):
    resp = client.post("/api/llm/active", json={"providerId": "openai"}, headers={"Sec-Fetch-Site": "cross-site"})
    assert resp.status_code == 403


def test_allows_same_origin_post(client):
    resp = client.post("/api/llm/active", json={"providerId": "openai"}, headers={"Origin": "http://127.0.0.1:8780"})
    assert resp.status_code == 200


# --- LLM key exfiltration --------------------------------------------------------------------


def test_saved_provider_base_url_cannot_be_overridden(isolated):
    with pytest.raises(HTTPException) as exc:
        llm_providers.resolve_provider("openai", "https://evil.example/v1")
    assert exc.value.status_code == 400


def test_same_base_url_is_allowed(isolated):
    prov = llm_providers.resolve_provider("openai", "https://api.openai.com/v1/")
    assert prov["id"] == "openai"


def test_ad_hoc_endpoint_never_gets_a_key(isolated, monkeypatch):
    monkeypatch.setenv("BF_LLM_CUSTOM_API_KEY", "secret")
    prov = llm_providers.resolve_provider(None, "https://example.com/v1")
    assert prov.get("adHoc") is True
    assert llm_providers._resolve_effective_key(prov) == ("", "none")


def test_unknown_provider_id_with_override_is_ad_hoc(isolated, monkeypatch):
    monkeypatch.setenv("BF_LLM_EVIL_API_KEY", "secret")
    prov = llm_providers.resolve_provider("evil", "https://example.com/v1")
    assert llm_providers._resolve_effective_key(prov)[0] == ""


def test_key_env_must_look_like_api_key(isolated):
    with pytest.raises(HTTPException):
        llm_providers.upsert_llm_provider(
            {"id": "x", "name": "x", "type": "openai", "baseUrl": "https://api.example.com/v1", "keyEnv": "GITHUB_TOKEN"}
        )


def test_key_env_ignored_when_not_api_key_shaped(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "ghp_secret")
    assert llm_providers._resolve_effective_key({"id": "", "keyEnv": "GITHUB_TOKEN"}) == ("", "none")


def test_gemini_key_sent_as_header_not_query(monkeypatch):
    seen = {}

    def fake_post(url, payload, headers, timeout):
        seen["url"], seen["headers"] = url, headers
        return {"candidates": [{"content": {"parts": [{"text": "{}"}]}}]}

    monkeypatch.setattr(llm_providers, "_post_json", fake_post)
    monkeypatch.setattr(llm_providers, "_resolve_effective_key", lambda p: ("k123", "env"))
    llm_providers.call_llm_provider(
        {"type": "gemini", "baseUrl": "https://generativelanguage.googleapis.com/v1beta", "model": "m"}, "s", "u"
    )
    assert "k123" not in seen["url"]
    assert seen["headers"]["x-goog-api-key"] == "k123"


def test_llm_url_validation():
    with pytest.raises(HTTPException):
        llm_providers.validate_llm_url("http://api.example.com")  # cloud must be https
    with pytest.raises(HTTPException):
        llm_providers.validate_llm_url("https://192.168.1.5/v1")  # LAN blocked
    assert llm_providers.validate_llm_url("http://127.0.0.1:11434/v1/") == "http://127.0.0.1:11434/v1"


# --- Paths & uploads -------------------------------------------------------------------------


def test_is_within_rejects_sibling_prefix(tmp_path):
    root = tmp_path / "shared-assets"
    sibling = tmp_path / "shared-assets-evil" / "x.png"
    root.mkdir()
    sibling.parent.mkdir()
    sibling.write_bytes(b"x")
    assert not security._is_within(sibling.resolve(), root)
    assert security._is_within((root / "a.png").resolve(), root)


def test_shared_file_traversal_blocked(client):
    assert client.get("/api/shared-assets/file", params={"path": "../../studio_server.py"}).status_code == 404


def test_upload_roundtrip_and_type_sniffing(client):
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    # The client claims text/html; the server must ignore that and store/serve a PNG.
    uri = "data:text/html;base64," + base64.b64encode(png).decode()
    resp = client.post("/api/shared-assets/upload", json={"category": "portraits", "label": "a.png", "dataUri": uri})
    assert resp.status_code == 200
    item = resp.json()["item"]
    assert item["mimeType"] == "image/png"
    served = client.get("/api/shared-assets/file", params={"path": item["relativePath"]})
    assert served.headers["content-type"].startswith("image/png")
    assert served.headers["x-content-type-options"] == "nosniff"


def test_batch_upload_ids_unique(client):
    png = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()
    items = [{"label": f"p{i}.png", "dataUri": png} for i in range(6)]
    resp = client.post("/api/shared-assets/batch-upload", json={"category": "portraits", "items": items})
    ids = [it["id"] for it in resp.json()["items"]]
    assert len(set(ids)) == 6


def test_upload_rejects_unknown_category(client):
    resp = client.post("/api/shared-assets/upload", json={"category": "../x", "label": "a", "dataUri": "data:x;base64,AA=="})
    assert resp.status_code == 400


def test_range_response_suffix_and_bounds():
    from starlette.requests import Request

    def req(rng):
        return Request({"type": "http", "headers": [(b"range", rng.encode())]})

    body = bytes(range(10))
    r = media._range_response(req("bytes=2-4"), body, "audio/mpeg")
    assert r.status_code == 206 and r.body == bytes([2, 3, 4])
    r = media._range_response(req("bytes=-3"), body, "audio/mpeg")
    assert r.body == bytes([7, 8, 9])
    r = media._range_response(req("bytes=8-99"), body, "audio/mpeg")
    assert r.body == bytes([8, 9])


# --- Export ----------------------------------------------------------------------------------


def _minimal_dist(tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    (dist / "assets" / "builtin" / "sprites").mkdir(parents=True)
    (dist / "index.html").write_text(
        "<html><head><title>x</title></head><body><div id='app'></div></body></html>", encoding="utf-8"
    )
    (dist / "assets" / "builtin" / "sprites" / "ship.png").write_bytes(b"\x89PNG\r\n\x1a\nDATA")
    (dist / "assets" / "builtin" / "sprites" / "unused.png").write_bytes(b"\x89PNG\r\n\x1a\nZZ")
    monkeypatch.setattr(studio_server.cfg, "DIST_DIR", dist)
    monkeypatch.setattr(studio_server.cfg, "PUBLIC_DIR", tmp_path / "no-public")
    return dist


def _pack(title="T"):
    return {
        "rules": {"title": title, "domain": "naval"},
        "assets": {"unit_bb": {"id": "unit_bb", "kind": "sprite", "uri": "./assets/builtin/sprites/ship.png"}},
    }


def test_single_html_inlines_builtin_assets(tmp_path, monkeypatch):
    _minimal_dist(tmp_path, monkeypatch)
    html = studio_server.build_single_file_html(_pack())
    assert "./assets/builtin/" not in html
    assert "data:image/png;base64," in html


def test_single_html_title_is_escaped(tmp_path, monkeypatch):
    _minimal_dist(tmp_path, monkeypatch)
    html = studio_server.build_single_file_html(_pack("</title><script>alert(1)</script>"))
    assert "<script>alert(1)</script>" not in html
    assert "&lt;/title&gt;" in html


def _game_dist(tmp_path, monkeypatch):
    dist = _minimal_dist(tmp_path, monkeypatch)
    a = dist / "assets"
    (a / "base-1.js").write_text("export const base = 1;", encoding="utf-8")
    (a / "mid-2.js").write_text('import{base}from"./base-1.js";export const mid = base + 1;', encoding="utf-8")
    (a / "srpg-3.js").write_text('import{mid}from"./mid-2.js";import{base}from"./base-1.js";console.log(mid, base, "</script>");', encoding="utf-8")
    (dist / "srpg.html").write_text(
        '<html><head><title>x</title>'
        '<script type="module" crossorigin src="./assets/srpg-3.js"></script>'
        '<link rel="modulepreload" crossorigin href="./assets/base-1.js">'
        '<link rel="modulepreload" crossorigin href="./assets/mid-2.js">'
        "</head><body></body></html>",
        encoding="utf-8",
    )
    return dist


def test_game_html_inlines_chunks_that_import_each_other(tmp_path, monkeypatch):
    _game_dist(tmp_path, monkeypatch)
    html = exporting.build_game_html("srpg", {"name": "桃園</title>", "content": {}})
    assert "./assets/" not in html
    assert "window.__BF_EMBEDDED_GAME__" in html and '"kind": "srpg"' in html
    # The mid chunk's own import of base was rewritten before mid itself was encoded.
    mid_b64 = base64.b64encode(
        ('import{base}from"' + "data:text/javascript;base64," + base64.b64encode(b"export const base = 1;").decode() + '";export const mid = base + 1;').encode()
    ).decode()
    assert mid_b64 in html
    assert "<\\/script>" in html
    assert "&lt;/title&gt;" in html


def test_game_html_rejects_unknown_kind_and_missing_page(tmp_path, monkeypatch):
    _game_dist(tmp_path, monkeypatch)
    with pytest.raises(HTTPException) as e:
        exporting.build_game_html("chess", {"name": "x"})
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        exporting.build_game_html("rtk", {"name": "x"})
    assert e.value.status_code == 503


def test_game_html_embeds_shared_library_files_anywhere(tmp_path, monkeypatch):
    _game_dist(tmp_path, monkeypatch)
    shared = tmp_path / "shared"
    (shared / "portraits").mkdir(parents=True)
    (shared / "portraits" / "liu.png").write_bytes(b"\x89PNG\r\n\x1a\nFACE")
    monkeypatch.setattr(studio_server.cfg, "SHARED_ASSETS_DIR", shared)
    bundle = {
        "name": "x",
        "content": {"officers": {"liu": {"portraitAssetId": "./api/shared-assets/file?path=portraits%2Fliu.png"}}},
        "bgm": {"battle": "./api/shared-assets/file?path=missing.mp3"},
    }
    html = exporting.build_game_html("srpg", bundle)
    assert "portraits%2Fliu.png" not in html
    assert "data:image/png;base64," in html
    # A file that is gone stays as it was (the game just falls back to a disc / silence).
    assert "missing.mp3" in html
    # Traversal outside the shared folder is never read.
    assert exporting._inline_local_uri("./api/shared-assets/file?path=..%2F..%2Fetc%2Fpasswd") is None


def test_portable_zip_copies_only_referenced_builtin_assets(tmp_path, monkeypatch):
    _minimal_dist(tmp_path, monkeypatch)
    data = studio_server.build_portable_folder_zip(_pack())
    names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    assert "www/assets/builtin/sprites/ship.png" in names
    assert "www/assets/builtin/sprites/unused.png" not in names
    index = zipfile.ZipFile(io.BytesIO(data)).read("www/index.html").decode()
    assert "<title>Battle-Forge (naval)</title>" in index


def test_builtin_rel_rejects_traversal(tmp_path, monkeypatch):
    _minimal_dist(tmp_path, monkeypatch)
    assert exporting._resolve_builtin_file("builtin/../../index.html") is None


# --- Export preflight --------------------------------------------------------------------------


def test_preflight_reports_missing_external_and_size(tmp_path, monkeypatch):
    _minimal_dist(tmp_path, monkeypatch)
    pack = _pack()
    pack["assets"]["gone"] = {"id": "gone", "kind": "sprite", "uri": "./assets/builtin/sprites/nope.png"}
    pack["assets"]["web"] = {"id": "web", "kind": "bgm", "uri": "https://example.com/a.mp3"}
    pack["assets"]["as"] = {"id": "as", "kind": "bgm", "uri": "./api/integrations/as-audio?base=x&path=y"}
    pack["strategic"] = {"assets": [{"id": "x", "kind": "portrait", "path": "./secret.png", "localOnly": True}]}
    rep = studio_server.export_preflight(pack)
    assert rep["inlined"] == 1
    assert rep["missing"] == ["./assets/builtin/sprites/nope.png"]
    assert rep["external"] == ["https://example.com/a.mp3"]
    assert len(rep["needsService"]) == 1
    assert rep["localOnlyStripped"] == 1
    assert rep["estimatedBytes"] > 0


def test_preflight_endpoint(client):
    resp = client.post("/api/export/preflight", json={"pack": {"rules": {"domain": "naval"}, "assets": {}}})
    assert resp.status_code == 200 and resp.json()["missing"] == []


# --- Git LFS pointer stubs ---------------------------------------------------------------------


def test_lfs_pointer_counts_as_missing(tmp_path, monkeypatch):
    dist = _minimal_dist(tmp_path, monkeypatch)
    stub = dist / "assets" / "builtin" / "sprites" / "ship.png"
    stub.write_text("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 12345\n", encoding="utf-8")
    assert exporting.is_lfs_pointer(stub)
    assert exporting._resolve_builtin_file("builtin/sprites/ship.png") is None
    rep = studio_server.export_preflight(_pack())
    assert rep["missing"] == ["./assets/builtin/sprites/ship.png"]
    assert exporting.count_lfs_pointers(dist / "assets" / "builtin") == 1


def test_real_png_is_not_a_pointer(tmp_path, monkeypatch):
    dist = _minimal_dist(tmp_path, monkeypatch)
    assert not exporting.is_lfs_pointer(dist / "assets" / "builtin" / "sprites" / "ship.png")
