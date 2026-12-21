"""Verify temporary source-ZIP handoff route/banner are not exposed in production safety app."""

from test_safe_journey import test_env


def test_source_download_route_and_banner_removed(test_env, monkeypatch, tmp_path):
    from api import main

    client, _ = test_env
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text('<html><body><div id="root"></div></body></html>')
    handoff = tmp_path / "deliverables"
    handoff.mkdir()
    archive = handoff / "OMEN-SECURE-source.zip"
    archive.write_bytes(b"PK-test-archive")
    monkeypatch.setattr(main, "BASE_DIR", tmp_path)
    monkeypatch.setattr(main, "FRONTEND_DIST_DIR", dist)

    response = client.get("/")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "/download-source" not in response.text
    assert client.get("/download-source").status_code == 404
