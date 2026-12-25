"""Run an opt-in E2E smoke test with real Chromium. No public deployment is touched."""
import argparse
import http.server
import json
import os
from pathlib import Path
import subprocess
import threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
APP_PATH = '/apps/scheduleforge/'
FIXED_MONDAY = '2026-05-04'


class Subpath(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def translate_path(self, path):
        if not path.startswith(APP_PATH):
            return str(ROOT / '.unavailable')
        return super().translate_path('/' + path[len(APP_PATH):])

    def log_message(self, *_):
        pass


def target(page, event_id):
    return page.locator(f'[data-event-id="{event_id}"]:visible')


def collect_page(page):
    errors, unexpected = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.on('request', lambda request: unexpected.append(request.url)
            if urlparse(request.url).hostname not in (None, '', '127.0.0.1') else None)
    return errors, unexpected


def jump(page, value=FIXED_MONDAY):
    page.locator('#jump-date').fill(value)


def fill_form(page, event):
    for field in ('title', 'start', 'end', 'location', 'notes'):
        if field in event:
            page.locator(f'#event-{field}').fill(event[field])
    for key in ('day', 'category', 'repeat'):
        if key in event:
            page.locator(f'#event-{key}').select_option(str(event[key]))


def open_data(page):
    page.locator('#open-data').click()
    expect(page.locator('#data-dialog')).to_be_visible()


def close_data(page):
    page.locator('#data-close').click()
    expect(page.locator('#data-dialog')).not_to_be_visible()


def confirm(page):
    expect(page.locator('#confirm-dialog')).to_be_visible()
    page.locator('#confirm-yes').click()


def desktop(browser, local_url, prefix_url, screenshot_dir):
    context = browser.new_context(viewport={'width': 1440, 'height': 960},
                                  locale='en-GB', timezone_id='UTC', accept_downloads=True)
    page = context.new_page()
    errors, unexpected = collect_page(page)
    page.goto(local_url)
    expect(page.locator('#page-title')).to_have_text('Plan your week.')
    jump(page, '2026-05-05')
    expect(page.locator('#week-number')).to_have_text('19')
    expect(page.locator('#week-parity')).to_have_text('ODD')
    expect(target(page, 'odd-systems')).to_have_count(1)
    expect(target(page, 'systems')).to_have_count(0)
    page.locator('#next-week').click()
    expect(page.locator('#week-parity')).to_have_text('EVEN')
    expect(target(page, 'odd-systems')).to_have_count(0)
    expect(target(page, 'systems')).to_have_count(1)
    expect(page.locator('#collision-list')).to_contain_text('Open studio')
    if screenshot_dir:
        page.screenshot(path=screenshot_dir / 'desktop.png', full_page=True, animations='disabled')
    page.locator('#prev-week').click()
    page.keyboard.press('/')
    expect(page.locator('#search')).to_be_focused()
    page.locator('#search').fill('lab')
    expect(target(page, 'writing')).to_have_count(1)
    expect(target(page, 'studio-brief')).to_have_count(0)
    page.locator('#show-all').click()
    expect(page.locator('#rules')).to_be_visible()
    expect(target(page, 'systems')).to_have_count(1)
    page.locator('#search').fill('')
    page.locator('#show-all').click()

    page.locator('#add-event').click()
    fill_form(page, {'title': 'Night shift test', 'day': 0, 'repeat': 'odd',
                     'start': '09:15', 'end': '08:00', 'category': 'project',
                     'location': 'Room QA', 'notes': 'Fictional entry'})
    page.locator('#save-event').click()
    expect(page.locator('#event-error')).to_contain_text('End time must be after start time')
    fill_form(page, {'end': '10:00'})
    expect(page.locator('#event-overlap')).to_contain_text('Studio brief')
    if screenshot_dir:
        page.screenshot(path=screenshot_dir / 'editor.png', full_page=True, animations='disabled')
    page.locator('#save-event').click()
    expect(page.locator('#event-dialog')).not_to_be_visible()
    candidate = page.locator('.event-card:visible', has_text='Night shift test')
    expect(candidate).to_have_count(1)
    candidate.click()
    fill_form(page, {'day': 3, 'start': '17:03', 'end': '17:46'})
    page.locator('#save-event').click()
    expect(candidate).to_contain_text('17:03–17:46')
    page.reload()
    jump(page, '2026-05-05')
    expect(candidate).to_have_count(1)

    open_data(page)
    with page.expect_download() as job:
        page.locator('#json-export').click()
    backup = json.loads(job.value.path().read_text())
    assert backup['format'] == 'scheduleforge'
    assert any(e['title'] == 'Night shift test' and e['day'] == 3 and e['start'] == '17:03' for e in backup['events'])
    page.locator('#ics-start').fill('2026-05-04')
    page.locator('#ics-end').fill('2026-05-10')
    expect(page.locator('#ics-summary')).to_contain_text('occurrences')
    with page.expect_download() as job:
        page.locator('#ics-form button').click()
    ics = job.value.path().read_bytes()
    assert b'DTSTART:20260507T170300\r\n' in ics
    assert b'SUMMARY:Night shift test\r\n' in ics
    assert b'SUMMARY:Systems lab' not in ics
    assert b'RRULE' not in ics
    assert b'METHOD:' not in ics
    page.locator('#ics-end').fill('2026-05-03')
    expect(page.locator('#ics-summary')).to_contain_text('must not be before')
    expect(page.locator('#data-error')).not_to_be_visible()
    page.locator('#ics-form button').click()
    expect(page.locator('#data-error')).to_contain_text('must not be before')

    page.locator('#import-file').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{}'})
    expect(page.locator('#data-error')).to_contain_text('ScheduleForge version 1 backup')
    bad_title = '<img src=x onerror=alert(1)>'
    backup['events'] = [
        {'id':'safe-fixture','title':bad_title,'day':0,'start':'10:05','end':'11:04',
         'category':'other','recurrence':'all','location':'Invented room','notes':'Fixture'},
    ]
    page.locator('#import-file').set_input_files({'name':'fixture.json','mimeType':'application/json','buffer':json.dumps(backup).encode()})
    page.locator('#confirm-no').click()
    close_data(page)
    expect(candidate).to_have_count(1)
    open_data(page)
    page.locator('#import-file').set_input_files({'name':'fixture.json','mimeType':'application/json','buffer':json.dumps(backup).encode()})
    confirm(page)
    close_data(page)
    expect(target(page,'safe-fixture')).to_contain_text(bad_title)
    expect(target(page,'safe-fixture').locator('img')).to_have_count(0)
    target(page,'safe-fixture').click()
    page.locator('#delete-event').click()
    page.locator('#confirm-no').click()
    expect(page.locator('#event-dialog')).to_be_visible()
    page.locator('#delete-event').click()
    confirm(page)
    expect(target(page,'safe-fixture')).to_have_count(0)
    open_data(page)
    page.locator('#load-example').click()
    expect(page.locator('#confirm-dialog')).not_to_be_visible()
    page.locator('#persist-choice').click()
    confirm(page)
    expect(page.locator('#persist-choice')).not_to_be_checked()
    assert page.evaluate("localStorage.getItem('scheduleforge.v1.timetable:/')") is None
    page.reload()
    expect(page.locator('#week-total')).to_have_text('0')
    open_data(page)
    page.locator('#load-example').click()
    page.locator('#persist-choice').check()
    page.locator('#clear-data').click()
    confirm(page)
    close_data(page)
    expect(page.locator('#week-total')).to_have_text('0')
    saved = page.evaluate("JSON.parse(localStorage.getItem('scheduleforge.v1.timetable:/'))")
    assert saved['events'] == []
    assert not errors, errors
    assert not unexpected, unexpected

    route = context.new_page()
    errors, unexpected = collect_page(route)
    route.goto(prefix_url)
    expect(route.locator('#page-title')).to_have_text('Plan your week.')
    expect(route.locator('#week-total')).not_to_have_text('0')
    assert not errors, errors
    assert not unexpected, unexpected
    context.close()


def mobile(browser, prefix_url, screenshot_dir):
    context = browser.new_context(viewport={'width': 390, 'height': 844},
                                  device_scale_factor=2, is_mobile=True, has_touch=True,
                                  locale='en-GB', timezone_id='UTC')
    page = context.new_page()
    errors, unexpected = collect_page(page)
    page.goto(prefix_url)
    jump(page, '2026-05-12')
    expect(page.locator('#agenda')).to_be_visible()
    expect(page.locator('#timeline')).not_to_be_visible()
    expect(page.locator('[data-day="1"]')).to_have_attribute('aria-pressed','true')
    expect(target(page,'systems')).to_have_count(1)
    assert page.evaluate('document.documentElement.scrollWidth === document.documentElement.clientWidth')
    if screenshot_dir:
        page.screenshot(path=screenshot_dir / 'mobile.png', full_page=True, animations='disabled')
    page.locator('[data-day="5"]').click()
    expect(target(page,'library')).to_have_count(1)
    page.locator('#agenda .day-agenda-header button').click()
    expect(page.locator('#event-day')).to_have_value('5')
    fill_form(page, {'title':'Mobile fixture','start':'13:17','end':'14:00'})
    page.locator('#save-event').click()
    expect(page.locator('.event-card:visible', has_text='Mobile fixture')).to_have_count(1)
    page.locator('#search').fill('systems')
    expect(target(page,'systems')).to_have_count(1)
    assert not errors, errors
    assert not unexpected, unexpected
    context.close()



def russian(browser, prefix_url, screenshot_dir):
    context = browser.new_context(viewport={'width': 360, 'height': 820}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True, locale='ru-RU', timezone_id='UTC')
    page = context.new_page()
    errors, unexpected = collect_page(page)
    page.goto(prefix_url)
    expect(page.locator('html')).to_have_attribute('lang','ru')
    expect(page.locator('#page-title')).to_have_text('План на неделю.')
    jump(page, '2026-05-12')
    expect(page.locator('#week-parity')).to_have_text('ЧЁТ.')
    expect(target(page,'systems')).to_contain_text('Практикум по системам')
    assert page.evaluate('document.documentElement.scrollWidth === document.documentElement.clientWidth')
    if screenshot_dir:
        page.screenshot(path=screenshot_dir / 'mobile-ru.png', full_page=True, animations='disabled')
    page.locator('#search').fill('занятия вторник')
    expect(target(page,'systems')).to_have_count(1)
    expect(target(page,'field-notes')).to_have_count(0)
    page.locator('#search').fill('')
    page.locator('#add-event').click()
    expect(page.locator('#event-dialog-title')).to_have_text('Новое событие')
    expect(page.locator('#event-form')).to_contain_text('По чётным неделям')
    fill_form(page, {'title':'Локальный тест','start':'13:17','end':'12:00'})
    page.locator('#save-event').click()
    expect(page.locator('#event-error')).to_contain_text('Конец должен быть позже начала')
    fill_form(page, {'end':'14:00'})
    page.locator('#save-event').click()
    expect(page.locator('.event-card:visible', has_text='Локальный тест')).to_have_count(1)
    open_data(page)
    expect(page.locator('#data-dialog-title')).to_have_text('Файлы и настройки')
    close_data(page)
    page.locator('#language').click()
    expect(page.locator('#page-title')).to_have_text('Plan your week.')
    expect(page.locator('.event-card:visible', has_text='Локальный тест')).to_have_count(1)
    expect(page.locator('#add-event')).to_have_attribute('aria-label','New event')
    page.reload()
    expect(page.locator('html')).to_have_attribute('lang','en')
    page.set_viewport_size({'width':320,'height':720})
    page.locator('#language').click()
    assert page.evaluate('document.documentElement.scrollWidth === 320 && document.documentElement.clientWidth === 320')
    assert not errors, errors
    assert not unexpected, unexpected
    context.close()



def offline(browser,prefix_url):
    context=browser.new_context(locale='en-GB', timezone_id='UTC')
    page=context.new_page()
    errors, unexpected=collect_page(page)
    page.goto(prefix_url)
    controlled=page.evaluate("""() => new Promise(resolve => {
      if(navigator.serviceWorker.controller) return resolve(true);
      const timeout=setTimeout(()=>resolve(false),5000);
      navigator.serviceWorker.addEventListener('controllerchange', ()=>{
        clearTimeout(timeout); resolve(!!navigator.serviceWorker.controller);
      },{once:true});
    })""")
    assert controlled, page.evaluate('navigator.serviceWorker.getRegistrations().then(list => list.map(r => [r.scope, r.installing?.state, r.waiting?.state, r.active?.state]))')
    scope=page.evaluate('navigator.serviceWorker.ready.then(worker => worker.scope)')
    assert scope==prefix_url, (scope,prefix_url)
    cache_records=page.evaluate("""async prefix => {
      const expected='scheduleforge-static:'+prefix+':v1';
      const cache=await caches.open(expected);
      return (await cache.keys()).map(request=>request.url);
    }""",prefix_url)
    expected_paths=['index.html','src/app.mjs','src/core.mjs','src/style.css','src/i18n.mjs',
                    'manifest.webmanifest','assets/mark.svg','assets/mark-192.png','assets/mark-512.png']
    assert sorted(cache_records)==sorted(prefix_url+suffix for suffix in expected_paths)
    context.set_offline(True)
    page.reload()
    expect(page.locator('#page-title')).to_have_text('Plan your week.')
    jump(page, '2026-05-05')
    page.locator('#add-event').click()
    fill_form(page, {'title':'Offline fixture', 'day':1, 'start':'17:00', 'end':'17:30'})
    page.locator('#save-event').click()
    expect(page.locator('.event-card:visible', has_text='Offline fixture')).to_have_count(1)
    page.reload()
    jump(page, '2026-05-05')
    expect(page.locator('.event-card:visible', has_text='Offline fixture')).to_have_count(1)
    assert not errors, errors
    assert not unexpected, unexpected
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--screenshots', action='store_true', help='Refresh docs screenshots from the test.')
    args = parser.parse_args()
    screenshot_dir = ROOT / 'docs' if args.screenshots else None
    if screenshot_dir:
        screenshot_dir.mkdir(exist_ok=True)
    env = dict(os.environ, PORT='0')
    with subprocess.Popen(['node', 'tools/serve.mjs'], cwd=ROOT, env=env, stdout=subprocess.PIPE,
                          text=True) as local, http.server.ThreadingHTTPServer(('127.0.0.1',0),Subpath) as static:
        try:
            local_url = local.stdout.readline().strip().split(' at ',1)[1]
            thread = threading.Thread(target=static.serve_forever, daemon=True)
            thread.start()
            prefix_url = f'http://127.0.0.1:{static.server_port}{APP_PATH}'
            with sync_playwright() as runtime:
                browser = runtime.chromium.launch(
                    executable_path=os.getenv('SCHEDULEFORGE_CHROMIUM') or None,
                    args=['--no-sandbox','--disable-dev-shm-usage'])
                desktop(browser, local_url, prefix_url, screenshot_dir)
                mobile(browser, prefix_url, screenshot_dir)
                russian(browser, prefix_url, screenshot_dir)
                offline(browser,prefix_url)
                browser.close()
            print('PASS: local entrypoint, project subpath, Chromium desktop, 390/360/320px mobile, RU/EN and offline reload.')
        finally:
            static.shutdown()
            local.terminate()


if __name__ == '__main__':
    main()
