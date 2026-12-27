#!/usr/bin/env python3
"""Tries the quickstart the way a visitor does, then removes it: start, demo data, sign-in, both imports.

Usage: scripts/smoke-quickstart.py <image prefix> [port]
The images <prefix>-api:<VERSION> and <prefix>-web:<VERSION> must exist. Runs in a throwaway folder under
its own project name, so it cannot reach another stack.
"""
import json
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
PREFIX = sys.argv[1]
PORT = sys.argv[2] if len(sys.argv) > 2 else '5399'
BASE = f'http://127.0.0.1:{PORT}'


def check(label, got, expected):
    if got != expected:
        raise SystemExit(f'FAIL {label}: expected {expected!r}, got {got!r}')
    print(f'ok   {label}')


def call(path, body=None, token=None, origin=f'http://localhost:{PORT}', cookies=None):
    headers = {'Content-Type': 'application/json', 'Origin': origin, 'X-Bankapp-Request': '1'}
    if token:
        headers['Cookie'] = f'bk_session={token}'
    data = None if body is None else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, data, headers), timeout=30) as reply:
            if cookies is not None:
                cookies.extend(reply.headers.get_all('Set-Cookie') or [])
            return reply.status, json.load(reply)
    except urllib.error.HTTPError as error:
        return error.code, error.read()[:300].decode(errors='replace')


def main(folder):
    project = f'bankapp-smoke-{secrets.token_hex(3)}'
    compose = ['docker', 'compose', '-p', project, '-f', str(folder / 'docker-compose.quickstart.yml'),
               '--env-file', str(folder / '.env'), '--project-directory', str(folder)]
    shutil.copy(ROOT / 'docker-compose.quickstart.yml', folder)
    (folder / '.env').write_text(
        f'POSTGRES_PASSWORD={secrets.token_hex(16)}\nENCRYPTION_KEY={secrets.token_hex(32)}\n'
        f'BANKAPP_IMAGE={PREFIX}\nBANKAPP_VERSION={(ROOT / "VERSION").read_text().strip()}\nWEB_PORT={PORT}\n')
    demo = compose + ['exec', '-T', 'backend', 'node', 'dist/demo.js']
    try:
        subprocess.run(compose + ['up', '-d', '--wait'], check=True)
        first = subprocess.run(demo, capture_output=True, text=True)
        check('demo command', first.returncode, 0)
        password = re.search(r'Password: (\S+)', first.stdout).group(1)
        login = {'username': 'demo', 'password': password}

        check('foreign origin refused', call('/api/auth/login', login, origin='http://192.0.2.1')[0], 403)
        cookies = []
        status, session = call('/api/auth/login', login, cookies=cookies)
        check('sign-in', status, 200)
        check('demo is administrator', session['user']['role'], 'admin')
        token = re.search(r'bk_session=([a-f0-9]+)', ''.join(cookies)).group(1)
        account = call('/api/accounts', token=token)[1][0]['id']

        expected = {'ofx': (2, 2, 3), 'csv': (2, 2, 0)}  # new, duplicate, pending
        for kind, counts in expected.items():
            body = {'csv': (folder / 'quickstart-backups' / f'demo-statement.{kind}').read_text(), 'preview': True}
            status, preview = call(f'/api/accounts/{account}/import', body, token)
            if status == 200 and preview.get('needs') == 'mapping':
                body['mapping'] = preview['mapping']  # what the app proposes to the user
                status, preview = call(f'/api/accounts/{account}/import', body, token)
            check(f'{kind} preview', status, 200)
            got = preview['counts']
            check(f'{kind} new/duplicate/pending', (got['new'], got['duplicate'], got['pending']), counts)
            body['preview'] = False
            status, done = call(f'/api/accounts/{account}/import', body, token)
            check(f'{kind} import', (status, done['imported']), (200, counts[0]))

        check('second demo run refused', subprocess.run(demo, capture_output=True).returncode, 1)
    except BaseException:
        subprocess.run(compose + ['logs', '--tail', '50'])
        raise
    finally:
        # The containers wrote as root: they empty the folder before they go.
        subprocess.run(compose + ['exec', '-T', 'backend', 'sh', '-c', 'rm -rf /backups/*'], capture_output=True)
        subprocess.run(compose + ['down', '-v'], capture_output=True)


with tempfile.TemporaryDirectory() as temporary:
    main(pathlib.Path(temporary))
