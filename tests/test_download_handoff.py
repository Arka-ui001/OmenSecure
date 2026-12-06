"""Source handoff download mechanics, without publishing arbitrary files."""
from html.parser import HTMLParser

from test_safe_journey import test_env


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.links.append(dict(attrs))


def test_download_opens_outside_embedded_preview(test_env, monkeypatch, tmp_path):
    from api import main
    client, _ = test_env
    dist = tmp_path / 'dist'
    dist.mkdir()
    (dist / 'index.html').write_text('<html><body><div id="root"></div></body></html>')
    handoff = tmp_path / 'deliverables'
    handoff.mkdir()
    archive = handoff / 'OMEN-SECURE-source.zip'
    archive.write_bytes(b'PK-test-archive')
    monkeypatch.setattr(main, 'BASE_DIR', tmp_path)
    monkeypatch.setattr(main, 'FRONTEND_DIST_DIR', dist)

    response = client.get('/')
    assert response.status_code == 200
    assert response.headers['cache-control'] == 'no-store'
    parser = Links()
    parser.feed(response.text)
    link = next(link for link in parser.links if link.get('href') == '/download-source')
    assert link['target'] == '_blank'
    assert 'noopener' in link['rel']
    # Don't initiate downloads in the sandboxed preview frame.
    assert 'download' not in link
    download = client.get('/download-source')
    assert download.status_code == 200
    assert download.content == archive.read_bytes()
    assert download.headers['content-type'] == 'application/zip'
    assert 'attachment;' in download.headers['content-disposition']

    archive.unlink()
    assert client.get('/download-source').status_code == 404
    assert 'href="/download-source"' not in client.get('/').text
