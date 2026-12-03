"""Optional real-browser smoke test; uses only the fixture's fictional users."""
import logging
import os
import threading

import pytest
from werkzeug.serving import make_server


def test_browser_core_workflows(ctx):
    playwright = pytest.importorskip('playwright.sync_api')
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    server = make_server('127.0.0.1', 0, ctx.app, threaded=True)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = 'http://127.0.0.1:' + str(server.server_port)
    try:
        with playwright.sync_playwright() as driver:
            try:
                options = {'channel': 'msedge'} if os.name == 'nt' else {}
                browser = driver.chromium.launch(headless=True, **options)
            except playwright.Error as exc:
                pytest.skip('Instale um navegador Playwright para executar este teste: ' + str(exc)[:100])
            page = browser.new_page(viewport={'width': 1440, 'height': 1000})
            errors, failures = [], []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('response', lambda response: failures.append(str(response.status) + ' ' + response.url)
                    if response.status >= 400 else None)
            page.context.add_cookies([{'name': 'session', 'value': ctx.client.get_cookie('session').value,
                                      'url': base}])
            page.goto(base, wait_until='networkidle')
            page.wait_for_function('window._authUser && _authUser.role==="admin"')
            page.evaluate('openProjModal()')
            page.fill('#p-name', 'Projeto de teste')
            page.evaluate('saveProject()')
            page.wait_for_function('_projects.length===1 && _pid')
            page.evaluate('openItemModal()')
            page.fill('#f-titulo', 'Tarefa de teste')
            page.evaluate('saveItem()')
            page.wait_for_function('_items.some(item=>item.titulo==="Tarefa de teste")')
            for view in ('dash', 'kanban', 'dash', 'config', 'pptview', 'uml', 'mapa', 'rotina', 'acessos'):
                page.evaluate('(view)=>setView(view)', view)
                page.wait_for_timeout(150)
            page.reload(wait_until='networkidle')
            page.wait_for_function('_items.some(item=>item.titulo==="Tarefa de teste")')
            browser.close()
            assert errors == []
            assert failures == []
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
