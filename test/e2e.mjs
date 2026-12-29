// Run against a local server: ADMIN_PASSWORD=... node test/e2e.mjs [http://localhost:8080]
// Creates and deletes test data. Never run it against a live shop.
import crypto from 'node:crypto';
import sharp from 'sharp';
const B = process.argv[2] ?? 'http://localhost:8080', J = { 'content-type': 'application/json' };
if (!/localhost|127\.0\.0\.1/.test(B)) throw new Error('Local server only.');
let failed = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'OK   ' : 'FAIL ', name, cond ? '' : extra); if (!cond) failed++; };
const raw = async (api, query, variables, headers = {}) => { const r = await fetch(`${B}/${api}`, { method: 'POST', headers: { ...J, ...headers }, body: JSON.stringify({ query, variables }) }); return { status: r.status, r, j: await r.json() }; };
const gql = async (...a) => { const x = await raw(...a); if (x.j.errors) throw new Error(JSON.stringify(x.j.errors).slice(0, 400)); return { d: x.j.data, r: x.r }; };

// Owner sign-in and OAuth for MCP, the same way Claude or ChatGPT does it
const login = async p => gql('admin-api', 'mutation($p:String!){login(username:"admin",password:$p){__typename}}', { p });
const l = await login(process.env.ADMIN_PASSWORD);
ok('owner signs in', l.d.login.__typename === 'CurrentUser', JSON.stringify(l.d));
const owner = { authorization: 'Bearer ' + l.r.headers.get('vendure-auth-token') };
ok('cookie is HttpOnly and SameSite', /httponly/i.test(l.r.headers.get('set-cookie') ?? '') && /samesite=lax/i.test(l.r.headers.get('set-cookie') ?? ''));
const mcpHeaders = { ...J, accept: 'application/json, text/event-stream' };
ok('MCP refuses without sign-in', (await fetch(B + '/mcp/admin', { method: 'POST', headers: mcpHeaders, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })).status === 401);
ok('MCP refuses a foreign Origin', (await fetch(B + '/mcp/admin', { method: 'POST', headers: { ...mcpHeaders, origin: 'https://zly.example' }, body: '{}' })).status === 403);
ok('customer MCP is off', (await fetch(B + '/mcp/shop', { method: 'POST', headers: mcpHeaders, body: '{}' })).status === 404);
const meta = await (await fetch(B + '/.well-known/oauth-authorization-server')).json();
const redirect = 'https://claude.ai/api/mcp/auth_callback';
const reg = await (await fetch(meta.registration_endpoint, { method: 'POST', headers: J, body: JSON.stringify({ client_name: 'Test', redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) })).json();
const verifier = crypto.randomBytes(32).toString('base64url'), challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const a = await fetch(meta.authorization_endpoint + '?' + new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'x', resource: B + '/mcp/admin' }), { redirect: 'manual' });
const requestToken = new URL(a.headers.get('location'), B).searchParams.get('request_token');
ok('a signed-out visitor cannot approve access', !!(await raw('admin-api', 'mutation($t:String!){authorizeMcpClient(requestToken:$t,approved:true){redirectUrl}}', { t: requestToken })).j.errors);
const fields = (await gql('admin-api', 'mutation($t:String!){authorizeMcpClient(requestToken:$t,approved:true){redirectUrl}}', { t: requestToken }, owner)).d.authorizeMcpClient;
const code = new URL(fields.redirectUrl).searchParams.get('code');
const exchange = v => fetch(meta.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: reg.client_id, code_verifier: v, resource: B + '/mcp/admin' }) });
const token = (await (await exchange(verifier)).json()).access_token;
ok('OAuth issues a token', !!token);
let id = 0;
const rpc = async (method, params) => { const r = await fetch(B + '/mcp/admin', { method: 'POST', headers: { ...mcpHeaders, authorization: 'Bearer ' + token, 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) }); const t = await r.text(); return JSON.parse(t.split('\n').find(x => x.startsWith('data:'))?.slice(5) ?? t); };
await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
const names = (await rpc('tools/list', {})).result.tools.map(t => t.name);
ok('own tools are listed', ['import_products', 'photo_upload_link', 'update_shop_info', 'get_shop_info', 'resend_order_email', 'delete_products'].every(n => names.includes(n)), names.join());
const call = async (name, args) => { const { result: r, error } = await rpc('tools/call', { name, arguments: args }); return error || r.isError ? { error: error?.message ?? r.content[0].text } : r.structuredContent ?? JSON.parse(r.content[0].text); };
const catalog = async () => (await fetch(B + '/katalog.json')).json();
const tag = 'Test ' + crypto.randomBytes(3).toString('hex');

// Import as from a spreadsheet
const rows = Array.from({ length: 40 }, (_, i) => ({ name: `${tag} zboží ${i}`, price_czk: 100 + i, stock: 5 }));
const bad = await call('import_products', { products: [...rows, { name: `${tag} bez ceny` }] });
ok('an import with an error saves nothing', /price is missing/.test(bad.error) && !(await catalog()).products.some(p => p.name.startsWith(tag)), JSON.stringify(bad));
const dry = await call('import_products', { products: rows, dry_run: true });
ok('a dry run saves nothing', dry.created?.length === 40 && !(await catalog()).products.some(p => p.name.startsWith(tag)), JSON.stringify(dry));
const imp = await call('import_products', { products: rows });
ok('40 products are on the web at once', imp.created?.length === 40 && (await catalog()).products.filter(p => p.name.startsWith(tag)).length === 40, JSON.stringify(imp).slice(0, 300));
const again = await call('import_products', { products: rows.map(r => ({ ...r, price_czk: 1 })) });
ok('a repeated import neither duplicates nor overwrites', again.skipped_existing?.length === 40 && (await catalog()).products.find(p => p.name === rows[3].name).price === undefined && (await catalog()).products.find(p => p.name === rows[3].name).variants[0].price === 103);
await call('import_products', { products: [{ ...rows[3], price_czk: 555.5, stock: 7 }], update_existing: true });
const up = (await catalog()).products.find(p => p.name === rows[3].name).variants[0];
ok('overwrites price and stock on request', up.price === 555.5 && up.available === 7, JSON.stringify(up));

const half = await call('import_products', { update_existing: true, products: [{ name: `${tag} polovina`, price_czk: 5 }, { name: rows[4].name, variants: [{ label: 'A', price_czk: 1 }] }] });
ok('an import failing halfway is fully rolled back', !!half.error && !(await catalog()).products.some(p => p.name === `${tag} polovina`), JSON.stringify(half).slice(0, 300));
const long = await call('import_products', { dry_run: true, products: Array.from({ length: 100 }, (_, i) => ({ name: `${tag} dlouhý ${i}`, price_czk: 1, description: 'ř'.repeat(1500) })) });
ok('a full import with 100 long descriptions passes', long.created?.length === 100, JSON.stringify(long).slice(0, 300));

await call('import_products', { products: [{ name: `${tag} kategorie`, price_czk: 5, category: ' Hodinky ' }] });
ok('a category reaches the web', (await catalog()).products.find(p => p.name === `${tag} kategorie`).category === 'Hodinky');

// Texts, contacts and dangerous content
const before = (await call('get_shop_info', {})).shop;
await call('update_shop_info', { phone: '+420 111 222 333', deliveryPriceCzk: 99 });
const c1 = await catalog();
ok('contact and delivery price are applied', c1.shop.phone === '+420 111 222 333' && c1.deliveryPriceCzk === 99 && c1.shop.address === before.address);
await call('update_shop_info', { phone: before.phone, deliveryPriceCzk: 150 });

// Photo from a phone
const watch = (await call('import_products', { products: [{ name: `${tag} hodinky`, price_czk: 4990, stock: 1, description: '<img src=x onerror=alert(1)>' }] })).created[0];
const link = await call('photo_upload_link', { product_id: watch.product_id });
const path = new URL(link.url).pathname;
const photo = await sharp({ create: { width: 4032, height: 3024, channels: 3, background: '#a63', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).withExif({ IFD0: { Copyright: 'tajne' } }).jpeg().toBuffer();
const send = (p, body) => fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
const sent = await send(path, photo);
ok('a photo uploads', sent.ok, sent.status + ' ' + (await sent.text()));
ok('an invalid link uploads nothing', (await send(path.slice(0, -3) + 'abc', Buffer.from('x'))).status === 404);
ok('the product in the link cannot be swapped', (await send(path.replace(/nahrat\/\d+/, 'nahrat/1'), Buffer.from('x'))).status === 404);
const notPhoto = await send(path, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
ok('a file that is not a photo is refused with a reason', notPhoto.status === 400 && /nejde otevřít/.test((await notPhoto.json()).error));
ok('an oversized file is refused', (await send(path, Buffer.alloc(16 * 1024 * 1024))).status === 413);
const w = (await catalog()).products.find(p => p.id === String(watch.product_id));
const img = await fetch(B + w.photos[0] + '?preset=karta'), buf = Buffer.from(await img.arrayBuffer());
ok('the photo is shown on the web without metadata', img.status === 200 && (await sharp(buf).metadata()).width === 700 && !buf.includes('tajne'), String(img.status));

for (const u of ['http://127.0.0.1:8080/health', 'http://localhost:5432/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]:8080/', 'http://2130706433/', 'file:///etc/passwd']) ok('download from an internal network is refused ' + u, !!(await call('upload_asset', { url: u })).error);

// Purchase
const shopper = () => { let h = {}; return async (q, v) => { const { d, r } = await gql('shop-api', q, v, h); const k = r.headers.get('vendure-auth-token'); if (k) h = { authorization: 'Bearer ' + k }; return d; }; };
const pays = async (S, method) => (await S('mutation($m:String!){addPaymentToOrder(input:{method:$m,metadata:{}}){__typename ...on ErrorResult{errorCode} ...on Order{totalWithTax}}}', { m: method })).addPaymentToOrder;
const prepare = async (S, variant, qty, ship = 'doruceni') => {
  const add = (await S('mutation($v:ID!,$q:Int!){addItemToOrder(productVariantId:$v,quantity:$q){__typename}}', { v: variant, q: qty })).addItemToOrder.__typename;
  if (add !== 'Order') return add;
  await S('mutation($i:CreateCustomerInput!){setCustomerForOrder(input:$i){__typename}}', { i: { firstName: 'Jan', lastName: 'Novák', emailAddress: crypto.randomBytes(4).toString('hex') + '@example.com' } });
  await S('mutation{setOrderShippingAddress(input:{fullName:"Jan Novák",streetLine1:"Dlouhá 1",city:"Praha",postalCode:"11000",countryCode:"CZ"}){__typename}}');
  const m = (await S('{eligibleShippingMethods{id code priceWithTax}}')).eligibleShippingMethods.find(x => x.code === ship);
  await S('mutation($s:[ID!]!){setOrderShippingMethod(shippingMethodId:$s){__typename}}', { s: [m.id] });
  return (await S('mutation{transitionOrderToState(state:"ArrangingPayment"){__typename ...on Order{state}}}')).transitionOrderToState.state;
};
const pay = async S => (await S('mutation{addPaymentToOrder(input:{method:"prevod",metadata:{}}){__typename ...on ErrorResult{errorCode} ...on Order{code totalWithTax state}}}')).addPaymentToOrder;
const wv = w.variants[0].id;
let races = 0;
for (let round = 0; round < 5; round++) {
  const p = (await call('import_products', { products: [{ name: `${tag} poslední ${round}`, price_czk: 1000, stock: 1 }] })).created[0];
  const v = (await catalog()).products.find(x => x.id === String(p.product_id)).variants[0].id;
  const shoppers = Array.from({ length: 6 }, shopper);
  const ready = await Promise.all(shoppers.map(S => prepare(S, v, 1)));
  const paid = await Promise.all(shoppers.map(pay));
  if (ready.every(s => s === 'ArrangingPayment') && paid.filter(x => x.__typename === 'Order').length === 1 && paid.filter(x => x.errorCode === 'PAYMENT_DECLINED_ERROR').length === 5) races++;
  else console.log(JSON.stringify({ ready, paid }));
}
ok('only one of six buys the last piece (5 rounds)', races === 5, String(races));
const S = shopper();
ok('an order goes through', (await prepare(S, wv, 1)) === 'ArrangingPayment');
const done = await pay(S);
ok('the price is computed on the server: 4990 + 150', done.totalWithTax === 514000 && /^\d{10}$/.test(done.code), JSON.stringify(done));
ok('a sold piece is no longer available', (await catalog()).products.find(p => p.id === w.id).variants[0].available === 0);
ok('more pieces than in stock cannot enter the cart', (await prepare(shopper(), up.id, 8)) === 'InsufficientStockError');
const orders = await call('list_orders', {});
ok('AI sees the order', JSON.stringify(orders).includes(done.code));
const oid = orders.items.find(o => o.code === done.code).id;
const noConfirm = await call('cancel_order', { id: oid });
ok('cancelling without confirmation does not happen', /confirm/i.test(JSON.stringify(noConfirm)) , JSON.stringify(noConfirm).slice(0, 200));

// Abuse
const huge = Buffer.from(await (await fetch(B + w.photos[0] + '?w=8000&h=8000&format=png')).arrayBuffer());
ok('a huge image size in the URL is ignored', (await sharp(huge).metadata()).width <= 800);
ok('the original photo is not public', (await fetch(B + w.photos[0].replace('/preview/', '/source/').replace('__preview', ''))).status === 404 && !!(await raw('shop-api', '{product(id:1){featuredAsset{source}}}')).j.errors);
for (const q of ['?preset=detail&format=avif&q=95&cache=false', '?format=png&w=5000']) {
  const s0 = Date.now(), r = await fetch(B + w.photos[0] + q), im = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
  ok('format and quality in the URL are ignored ' + q, im.format === 'jpeg' && im.width <= 2000 && Date.now() - s0 < 2000, im.format + im.width);
}
const file = w.photos[0].replace('/assets/preview/', '');
for (const p of ['/assets/cache/preview/' + file, '/assets/%73ource/' + file, '/assets//source/' + file, '/assets/preview/..%2fsource/' + file, '/assets/source%2f' + file]) ok('bypassing previews fails ' + p.split(file)[0], (await fetch(B + p)).status === 404);
ok('bulk add to cart is off', !!(await raw('shop-api', 'mutation{addItemsToOrder(inputs:[{productVariantId:1,quantity:1}]){__typename}}')).j.errors);
const mk = async (name, price_czk, stock) => { const p = (await call('import_products', { products: [{ name: `${tag} ${name}`, price_czk, stock }] })).created[0]; return { pid: p.product_id, vid: (await catalog()).products.find(x => x.id === String(p.product_id)).variants[0].id }; };
const cheap = await mk('levné', 10, 500), dear = await mk('drahé', 50000, 500);
let odd = 0, twice = 0;
for (let i = 0; i < 15; i++) {
  const X = shopper(); await prepare(X, cheap.vid, 1, 'odber');
  await Promise.all([pay(X), X('mutation($v:ID!){t:transitionOrderToState(state:"AddingItems"){__typename} a:addItemToOrder(productVariantId:$v,quantity:2){__typename}}', { v: dear.vid }).catch(() => {})]);
  const Y = shopper(); await prepare(Y, cheap.vid, 1, 'odber'); await Promise.all([pay(Y), pay(Y), pay(Y)].map(p => p.catch(() => {})));
}
const full = (await gql('admin-api', '{orders(options:{take:60,sort:{id:DESC}}){items{state totalWithTax payments{state amount} lines{productVariant{id}}}}}', {}, owner)).d.orders.items.filter(o => o.payments?.some(p => p.state === 'Authorized'));
for (const o of full) { const paid = o.payments.filter(p => p.state === 'Authorized'); if (paid.length > 1) twice++; if (o.state !== 'PaymentAuthorized' || paid[0].amount !== o.totalWithTax) odd++; }
ok('a concurrent edit cannot lower the paid amount (15 tries)', full.length >= 15 && odd === 0, `${full.length}/${odd}`);
ok('an order is not paid twice', twice === 0, String(twice));
const guest = (S, i) => S('mutation($i:CreateCustomerInput!){setCustomerForOrder(input:$i){__typename ...on Order{customer{firstName phoneNumber title}}}}', { i }).then(d => d.setCustomerForOrder);
const mailA = crypto.randomBytes(4).toString('hex') + '@example.com', V1 = shopper(), V2 = shopper();
await V1('mutation($v:ID!){addItemToOrder(productVariantId:$v,quantity:1){__typename}}', { v: cheap.vid }); await guest(V1, { firstName: 'Oběť', lastName: 'Nová', emailAddress: mailA, phoneNumber: '777123456' });
await V2('mutation($v:ID!){addItemToOrder(productVariantId:$v,quantity:1){__typename}}', { v: cheap.vid }); const stolen = await guest(V2, { firstName: 'Zlý', lastName: 'X', emailAddress: mailA });
ok('knowing an e-mail neither reveals a phone nor overwrites a customer', stolen.customer.phoneNumber !== '777123456' && (await V1('{activeOrder{customer{firstName}}}')).activeOrder.customer.firstName === 'Oběť', JSON.stringify(stolen));
for (const m of ['a@a.cz, b@b.cz', 'a@a.cz\nBcc: b@b.cz', '<a@a.cz>', 'x']) ok('an invalid e-mail is refused ' + JSON.stringify(m), await guest(V2, { firstName: 'a', lastName: 'b', emailAddress: m }).then(() => false, () => true));
const t0 = Date.now(), flood = await raw('shop-api', `mutation{${Array.from({ length: 200 }, (_, i) => `a${i}:registerCustomerAccount(input:{emailAddress:"x${i}@a.cz",password:"heslo12345"}){__typename}`).join(' ')}}`);
ok('mass registration does not load the server', !!flood.j.errors && Date.now() - t0 < 1000, String(Date.now() - t0));
ok('more than five operations at once are refused', !!(await raw('shop-api', `mutation{${Array.from({ length: 6 }, (_, i) => `a${i}:removeAllOrderLines{__typename}`).join(' ')}}`)).j.errors);
const P = shopper(); await prepare(P, cheap.vid, 1); await call('import_products', { update_existing: true, products: [{ name: `${tag} levné`, price_czk: 999 }] });
ok('after a price rise the old price cannot be paid', (await pay(P)).errorCode === 'PAYMENT_DECLINED_ERROR');
const Dl = shopper(); await prepare(Dl, cheap.vid, 1); await call('update_shop_info', { deliveryPriceCzk: 500 });
ok('after a delivery price rise the old price cannot be paid', (await pay(Dl)).errorCode === 'PAYMENT_DECLINED_ERROR'); await call('update_shop_info', { deliveryPriceCzk: 150 });
const K1 = shopper(); await prepare(K1, cheap.vid, 1, 'doruceni');
ok('the cash on delivery fee cannot be bypassed', (await pays(K1, 'pri-prevzeti')).errorCode === 'PAYMENT_DECLINED_ERROR');
const base = (await catalog()).products.find(p => p.variants.some(v => v.id === cheap.vid)).variants[0].price;
const K2 = shopper(); await prepare(K2, cheap.vid, 1, 'dobirka');
ok('cash on delivery is charged: 150 + 40', (await pays(K2, 'pri-prevzeti')).totalWithTax === (base + 190) * 100);
await call('update_shop_info', { codFeeCzk: 60 });
ok('the cash on delivery fee can be changed', (await catalog()).codFeeCzk === 60 && (await catalog()).deliveryPriceCzk === 150); await call('update_shop_info', { codFeeCzk: 40 });
const wrong = await call('update_shop_info', { bankAccount: '19-2000145398/0800' });
ok('a typo in the bank account is not saved', /typo/.test(wrong.error) && (await catalog()).iban === null, JSON.stringify(wrong).slice(0, 200));
const right = await call('update_shop_info', { bankAccount: '19-2000145399/0800' });
ok('the bank account converts to the right IBAN', right.iban_for_qr === 'CZ6508000000192000145399' && (await catalog()).iban === 'CZ6508000000192000145399', JSON.stringify(right).slice(-200));
await call('update_shop_info', { bankAccount: '' });
const zero = await mk('nulové', 5, 1), change = zz => gql('admin-api', 'mutation($i:[UpdateProductVariantInput!]!){updateProductVariants(input:$i){id}}', { i: [zz] }, owner);
await change({ id: zero.vid, price: 0 });
const Zs = [shopper(), shopper()]; for (const Z of Zs) await prepare(Z, zero.vid, 1, 'odber'); for (const Z of Zs) await pay(Z).catch(() => {});
for (const Z of Zs) await Z('mutation{transitionOrderToState(state:"PaymentSettled"){__typename}}').catch(() => {});
const zeroOrders = (await gql('admin-api', '{orders(options:{take:10,sort:{id:DESC}}){items{state lines{productVariant{id}}}}}', {}, owner)).d.orders.items.filter(o => o.lines.some(x => x.productVariant.id === zero.vid) && /^Payment/.test(o.state));
ok('even free goods sell only once', zeroOrders.length === 1, String(zeroOrders.length));
const H = shopper(); await prepare(H, dear.vid, 1); await call('update_product', { id: dear.pid, input: { enabled: false } });
ok('hidden goods cannot be ordered', (await pay(H)).errorCode === 'PAYMENT_DECLINED_ERROR' && !(await catalog()).products.some(p => p.id === String(dear.pid)));
await call('update_product', { id: dear.pid, input: { enabled: true } });
ok('other people’s orders are not public', !!(await raw('shop-api', '{orders{items{code}}}')).j.errors);
ok('an order cannot be read by its code', !(await raw('shop-api', 'query($c:String!){orderByCode(code:$c){code customer{emailAddress}}}', { c: done.code })).j.data?.orderByCode);
const resent = await call('resend_order_email', { order_code: done.code, to: ['owner', 'customer'] });
ok('resending an e-mail sends it or says why not', resent.error?.includes('not set up') || resent.results?.every(r => r.sent), JSON.stringify(resent));
ok('no e-mail is sent for an unknown order', !!(await call('resend_order_email', { order_code: '0', to: ['customer'] })).error);
ok('the admin requires sign-in', !!(await raw('admin-api', '{orders{items{code}}}')).j.errors);
ok('the API schema is not public', !!(await raw('shop-api', '{__schema{types{name}}}')).j.errors);
const cors = await fetch(B + '/shop-api', { method: 'POST', headers: { ...J, origin: 'https://zly.example' }, body: '{"query":"{activeOrder{id}}"}' });
ok('a foreign site cannot read the API', !cors.headers.get('access-control-allow-origin'));
for (const p of ['/../package.json', '/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json', '/dist/config.js', '/.env']) ok('server files are not accessible ' + p, (await fetch(B + p)).status >= 400);
const guess = `mutation{${Array.from({ length: 12 }, (_, i) => `a${i}:login(username:"admin",password:"spatne${i}"){__typename}`).join(' ')}}`;
await raw('admin-api', guess);
ok('after ten wrong passwords even the right one is refused', (await login(process.env.ADMIN_PASSWORD)).d.login.__typename === 'InvalidCredentialsError');
ok('a signed-in owner is not affected', !(await raw('admin-api', '{activeAdministrator{id}}', {}, owner)).j.errors);

const withdraw = b => fetch(B + '/odstoupeni', { method: 'POST', headers: J, body: JSON.stringify(b) });
const buyer = orders.items.find(o => o.code === done.code).customer.emailAddress;
const w1 = await withdraw({ name: 'Jan Novák', orderCode: done.code, email: buyer }), w2 = await withdraw({ name: 'Zlý\nBcc: x', orderCode: done.code, email: 'cizi@example.com' });
ok('a withdrawal is accepted and does not reveal whether the order matches', w1.ok && w2.ok && Object.keys(await w1.json()).join() === Object.keys(await w2.json()).join());
const wl = (await call('list_withdrawals', {})).withdrawals;
ok('AI sees withdrawals and which ones match an order', wl[1].verified === true && wl[0].verified === false && !wl[0].name.includes('\n'), JSON.stringify(wl.slice(0, 2)));
ok('an incomplete withdrawal is refused with a reason', (await withdraw({ name: 'x', orderCode: '1', email: 'a@a.cz, b@b.cz' })).status === 400);
let refused = 0; for (let i = 0; i < 6; i++) refused += (await withdraw({ name: 'x', orderCode: '1', email: 'a@example.com' })).status === 400;
ok('the withdrawal form cannot be used to flood mailboxes', refused >= 3, String(refused));
const legal = (await catalog()).legal;
ok('draft terms are shown and missing seller details stand out', legal.terms.includes('[doplňte: jméno nebo firma') && !/\{\w+\}/.test(legal.terms + legal.privacy));
await call('update_shop_info', { seller: 'Test s.r.o., IČO 12345678' });
ok('seller details fill the terms', (await catalog()).legal.terms.includes('Test s.r.o., IČO 12345678')); await call('update_shop_info', { seller: '' });

const kill = (await catalog()).products.filter(p => p.name.startsWith(tag)).slice(0, 3).map(p => p.id);
ok('deleting without confirmation does not happen', /confirm/i.test(JSON.stringify(await call('delete_products', { product_ids: kill }))) && (await catalog()).products.filter(p => kill.includes(p.id)).length === 3);
ok('one unknown ID stops the whole deletion', /Nothing was deleted/.test((await call('delete_products', { product_ids: [...kill, 999999], confirm: true })).error) && (await catalog()).products.filter(p => kill.includes(p.id)).length === 3);
const removed = await call('delete_products', { product_ids: kill, confirm: true });
ok('confirmed deletion removes the products', removed.deleted?.length === 3 && !(await catalog()).products.some(p => kill.includes(p.id)), JSON.stringify(removed));
ok('orders survive product deletion', JSON.stringify(await call('list_orders', { limit: 100 })).includes(done.code));

const gone = (await catalog()).products.filter(p => p.name.startsWith(tag));
for (const p of gone) await gql('admin-api', 'mutation($i:ID!){deleteProduct(id:$i){result}}', { i: p.id }, owner);
ok('cleanup', !(await catalog()).products.some(p => p.name.startsWith(tag)));
console.log(failed ? `\nFailed: ${failed}` : '\nAll passed.');
process.exit(failed ? 1 : 0);
