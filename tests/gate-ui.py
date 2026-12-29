"""Exercise the shipped console JS in isolated Edge with captured synthetic HTTP data."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,sys,os
root=Path(sys.argv[1])
data=json.loads((root/'capture.json').read_text(encoding='utf8'))
out=Path(os.environ.get('EVIDENCE',root))
with sync_playwright() as w:
 b=w.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' if os.name=='nt' else os.getenv('GATE_CHROME'),headless=True,args=['--disable-background-networking'])
 try:
  page=b.new_page(viewport=dict(width=1366,height=900))
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   if r.request.url=='http://localhost/':r.fulfill(content_type='text/html',body=(root/'console.html').read_bytes())
   elif r.request.url.endswith('/api/traffic'):r.fulfill(json=data['traffic'])
   else:r.fulfill(json={})
  page.route('**/*',route)
  page.goto('http://localhost/')
  count=len(data['cases'])
  label=f"{count} client request"+("s" if count!=1 else "")+" failed in the last 5 minutes"
  page.get_by_text(label,exact=True).first.wait_for(timeout=5000)
  body=page.locator('body').inner_text()
  assert 'All systems nominal' not in body and 'Nothing needs your attention' not in body
  page.screenshot(path=out/f'overview-{count}.png')
  with page.expect_response('**/api/traffic',timeout=5000):
   page.locator('[data-page=traffic]').first.evaluate('x=>x.click()')
  page.wait_for_timeout(300)
  for item in data['cases']:
   selector='.feed-row[data-request-id="'+item['id']+'"] .req-status'
   status=page.locator(selector).first
   status.wait_for(timeout=4500)
   actual=status.inner_text()
   for part in [str(item['http']),item['code'],item['reason']]:
    assert part in actual,(part,actual)
   print('DOM',item['id'],actual)
  page.screenshot(path=out/f'traffic-desktop-{count}.png')
  page.set_viewport_size(dict(width=740,height=850))
  page.wait_for_timeout(450)
  assert not page.locator('.sidebar').first.is_visible()
  for item in data['cases']:
   assert page.locator('.feed-row[data-request-id="'+item['id']+'"] .req-status').first.is_visible()
  page.screenshot(path=out/f'traffic-{count}.png')
  assert not errors,errors
 finally:b.close()
