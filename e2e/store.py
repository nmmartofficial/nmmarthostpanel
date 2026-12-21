"""Playwright browser checks using synthetic responses only."""
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

root = Path('/tmp/nm-e2e10')
origin = 'http://localhost'
user = dict(id='test-user', email='staff@fixture.invalid', app_metadata={}, user_metadata={})
scope = dict(company_code='TEST', tenant_id=1)
admin = dict(**scope, id=2, auth_user_id=user['id'], name='Test Admin', role='super_admin', status='active')
store = dict(id=1, company_code='TEST', company_slug='test', name='Test Store', status='active')
tea = dict(**scope, id=3, name='Sample Tea', itname='Sample Tea', barcode='00123', stock=0,
           purcrate=100, gst_percent=5, sale_rate=150, mrp=160, is_active=True)
tables = dict(app_config=[dict(**scope,id=6,key='pos_gst_pricing_mode',value='inclusive')],admin_users=[admin], companies=[store], products=[tea,dict(tea,id=4,stock=10,
              name='Coffee',itname='Coffee',barcode='00456')], account_master=[
              dict(**scope,id=5,account_type='Supplier',name='Test Supplier')])

def scenario(browser, width, orders_launch=False):
    page = browser.new_page(viewport=dict(width=width,height=880), service_workers='block')
    page.set_default_timeout(20000)
    sales = []
    outage = False
    errors, dialogs, purchases = [], [], []

    def serve(route):
        request = route.request
        url = urlparse(request.url)
        if url.hostname == 'localhost':
            path = (root / url.path.lstrip('/')).resolve()
            if not path.is_relative_to(root):
                return route.abort()
            return route.fulfill(path=path if path.is_file() else root/'index.html')
        if url.hostname != 'fixture.invalid':
            return route.abort()
        key = url.path.split('/')[-1]
        if key == 'products' and outage:
            return route.fulfill(status=403,json={'message':'Offline fixture unavailable'},
                                 headers={'Access-Control-Allow-Origin':'*'})
        data = tables.get(key, []) if request.method == 'GET' else []
        if int(parse_qs(url.query).get('offset',['0'])[0]): data=[]
        if key == 'token':
            data = dict(user=user, access_token='fixture', refresh_token='fixture', expires_in=3600, token_type='bearer')
        if key == 'user':
            data = user
        if key == 'pos_cashier_shift_current':
            data = dict(id=10,status='open')
        if key in ('place_order_atomic', 'place_order_once'):
            sales.append(request.post_data_json['p_payload'])
            if len(sales) == 1:
                return route.fulfill(status=409,json={'message':'Synthetic checkout retry'},
                                     headers={'Access-Control-Allow-Origin':'*'})
            data = 17
        if key == 'create_purchase_atomic':
            purchases.append(request.post_data_json['p_payload'])
            if len(purchases) == 1:
                return route.fulfill(status=409,json={'message':'Synthetic purchase rejected'},
                                     headers={'Access-Control-Allow-Origin':'*'})
            data = dict(purchase_id=7)
        if request.headers.get('accept') == 'application/vnd.pgrst.object+json' and isinstance(data,list):
            data = data[0] if data else {}
        route.fulfill(json=data, headers={'Access-Control-Allow-Origin':'*'})

    page.route('**/*',serve)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
    if orders_launch:
        page.goto(origin+'/orders?mode=app')
        page.wait_for_url(origin+'/login')
    else:
        page.goto(origin)
        page.locator('a[href="/login"]').first.click()
    page.locator('input[type=email]').fill(user['email'])
    page.locator('input[type=password]').fill('Synthetic-123')
    page.locator('button[type=submit]').click()
    if orders_launch:
        page.wait_for_url(origin+'/orders?mode=app')
        page.get_by_text('No orders',exact=False).first.wait_for(state='attached')
        assert page.url == origin+'/orders?mode=app' and not errors, (page.url,errors)
        print(width,'Orders launch and login redirect OK')
        page.close()
        return
    page.wait_for_url(origin+'/dashboard')
    page.get_by_text('Top Categories',exact=True).first.wait_for(state='attached')
    print(width,'dashboard OK')
    page.goto(origin+'/self-checkout')
    page.get_by_text('2 products loaded',exact=False).first.wait_for(state='attached')
    barcode = page.get_by_placeholder('Enter barcode')
    def scan(code):
        barcode.fill(code)
        barcode.press('Enter')
    scan('00123')
    page.get_by_text('Item out of stock.').first.wait_for()
    scan('00456')
    page.get_by_text('₹7.14', exact=True).first.wait_for()
    page.get_by_text('Review unpaid cart').click()
    page.get_by_text('Estimate ₹150.00').wait_for()
    assert not sales
    page.get_by_text('Review in staff POS').click()
    page.wait_for_url(origin+'/sale-entry')
    page.get_by_text('1 items',exact=False).first.wait_for(state='attached')
    assert not sales
    print(width,'self-checkout handoff OK')
    page.goto(origin+'/sale-entry')
    search=page.locator('input[aria-label="Product search"]').first
    page.get_by_text('2 products loaded',exact=False).first.wait_for(state='attached')
    if width < 1024:
        page.get_by_role('button',name='Products',exact=True).first.click()
    search.fill('00456')
    search.press('Enter')
    if width < 1024:
        page.get_by_text('Bill (1)',exact=True).first.click()
    page.get_by_text('1 items',exact=False).first.wait_for(state='attached')
    assert '150.00' in page.locator('body').inner_text()
    print(width,'POS scan and amount OK')
    if width < 1024:
        page.get_by_role('button',name='Products',exact=True).first.click()
    page.get_by_text('Complete Bill / Payment',exact=True).click()
    cash = page.get_by_text('Cash Amount',exact=True).locator('..').locator('input')
    complete = page.get_by_text('Complete Sale (Enter)',exact=True)
    cash.fill('149')
    assert complete.is_disabled() and not sales
    cash.fill('150')
    complete.click()
    page.get_by_text('Synthetic checkout retry',exact=False).first.wait_for()
    if width == 1366:
        page.reload()
        page.get_by_text('2 products loaded',exact=False).first.wait_for(state='attached')
        search.fill('00456')
        search.press('Enter')
        page.get_by_text('1 items',exact=False).first.wait_for(state='attached')
        page.get_by_text('Complete Bill / Payment',exact=True).click()
        cash.fill('150')
    complete.click()
    page.wait_for_function("!document.body.innerText.includes('COMPLETE SALE (ENTER)')")
    assert len(sales) == 2 and sales[0]['transaction_id'] == sales[1]['transaction_id'], len(sales)
    assert sales[1]['order_header']['total_amount'] == sales[1]['payment']['amount'] == 150
    assert sales[1]['order_header']['company_code'] == 'TEST'
    assert sales[1]['payment']['tenders'] == dict(cash=150,upi=0,card=0)
    print(width,'checkout retry OK')
    outage = True
    page.goto(origin+'/stock-alerts')
    retry = page.get_by_text('Retry inventory')
    retry.wait_for()
    assert 'NO CURRENT ALERTS' not in page.locator('body').inner_text().upper()
    outage = False
    retry.click(timeout=45000)
    page.locator('tbody button').first.wait_for()
    page.get_by_placeholder('Search items...').fill('missing')
    page.get_by_text('No matching alerts').wait_for()
    page.get_by_placeholder('Search items...').fill('00123')
    page.locator('tbody button').first.click()
    page.get_by_text('Prepare purchase').first.click()
    page.locator('fieldset select').first.select_option('5')
    page.get_by_placeholder('INV-001').fill('A-1')
    page.locator('tbody input').first.fill('3')
    paid=page.locator('fieldset input[type=number]').first
    paid.fill('316')
    submit=page.get_by_text('Complete Purchase Entry')
    submit.click()
    assert not purchases and 'payment' in dialogs[-1], dialogs
    paid.fill('20')
    submit.click()
    page.wait_for_function("!document.querySelector('fieldset').disabled")
    assert len(purchases)==1 and 'Synthetic purchase rejected' in dialogs[-1],dialogs
    assert paid.input_value() == '20' and page.get_by_placeholder('INV-001').input_value() == 'A-1'
    submit.click()
    page.wait_for_function("!document.querySelector('fieldset').disabled")
    assert len(purchases)==2 and purchases[1]['purchase_header']['balance_due']==295, (purchases,dialogs)
    assert not errors,errors
    print(width,'purchase OK',dialogs)
    page.close()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    scenario(browser,390,orders_launch=True)
    for width in (390,1366):
        scenario(browser,width)
    browser.close()
