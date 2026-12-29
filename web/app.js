'use strict';
const $ = id => document.getElementById(id);
/** Builds elements through textContent, so text from the database can never run code. */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false && x !== ''));
  return e;
}
const kc = n => new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 }).format(n) + ' Kč';
let D;
/** The last order survives a page reload, so the customer does not lose the payment details. */
const last = {
  get() { try { return JSON.parse(sessionStorage.getItem('objednavka')) || this.v; } catch { return this.v; } },
  set(v) { this.v = v; try { sessionStorage.setItem('objednavka', JSON.stringify(v)); } catch {} },
};

let memory = [];
const cart = {
  get() { try { memory = JSON.parse(localStorage.getItem('kosik') || '[]'); } catch {} return Array.isArray(memory) ? memory : []; },
  set(v) { memory = v; try { localStorage.setItem('kosik', JSON.stringify(v)); } catch {} drawCart(); },
};
const findVariant = id => { for (const p of D.products) for (const v of p.variants) if (v.id === id) return { p, v }; };
function cartLines() { return cart.get().map(l => ({ ...findVariant(l.id), qty: l.qty })).filter(l => l.v); }
function drawCart() { const n = cartLines().reduce((a, l) => a + l.qty, 0); $('cart').textContent = n ? `Košík (${n})` : 'Košík'; }

function logo(el) { const w = D.shop.shopName.split(' '); const last = w.length > 1 ? w.pop() : ''; el.replaceChildren(w.join(' '), last ? ' ' : '', last ? h('b', {}, last) : ''); }
function pic(p, preset, eager) {
  return h('span', { class: 'pic' + (p.photos[0] ? '' : ' empty') }, p.kind && preset !== 'thumb' && h('span', { class: 'tag' }, p.kind),
    p.photos[0] ? h('img', { src: `${p.photos[0]}?preset=${preset}`, alt: p.name, loading: eager ? 'eager' : 'lazy' }) : h('span', { class: 'nophoto', 'aria-hidden': 'true' }, p.name));
}
const sold = p => p.variants.every(v => v.available < 1);
const byline = p => [p.author, p.technique].filter(Boolean).join(' · ');
function card(p) {
  const min = p.variants[0].price, many = p.variants.length > 1;
  return h('a', { class: 'card', href: '#/dilo/' + p.slug }, pic(p, 'karta'), h('h3', {}, p.name), byline(p) && h('div', { class: 'meta' }, byline(p)),
    h('div', { class: 'price' }, sold(p) ? 'Prodáno' : [many && 'od ', kc(min), many && h('small', {}, ' · více variant')]));
}
const ORDER = 'Objednávka zavazující k platbě'; // wording required by § 1826a of the Czech Civil Code
const PAGE = 60; // products drawn at once
let search = '';
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const haystack = p => (p.words ??= plain([p.name, p.author, p.technique, p.category, p.kind, p.description].join(' ')));
/** Minimal formatting for the legal texts: "## " is a heading, "- " a list item. */
const article = t => t.split(/\n\s*\n/).filter(Boolean).map(x => x.startsWith('## ') ? h('h2', {}, x.slice(3)) : x.startsWith('- ') ? h('ul', {}, x.split('\n').map(l => h('li', {}, l.replace(/^- /, '')))) : h('p', { class: 'pre' }, x));
const paragraphs = t => t.split(/\n\s*\n/).filter(Boolean).map(x => h('p', { class: 'pre' }, x));
const emph = t => t.split(/\*([^*]+)\*/).map((x, i) => (i % 2 ? h('em', {}, x) : x));

const pages = {
  ''() {
    const s = D.shop, f = D.products.filter(p => p.featured), list = (f.length ? f : D.products).slice(0, 3);
    return [
      h('div', { class: 'wrap' },
        h('section', { class: 'hero' }, s.tagline && h('p', { class: 'eyebrow' }, s.tagline), h('h1', {}, emph(s.heroTitle || s.shopName)), s.heroText && h('p', {}, s.heroText),
          h('div', { class: 'actions' }, h('a', { class: 'btn full', href: '#/galerie' }, 'Prohlédnout nabídku'), s.aboutText && h('a', { class: 'btn', href: '#/o-nas' }, s.aboutTitle || 'O nás'))),
        list.length > 0 && h('section', {}, h('div', { class: 'head' }, h('h2', {}, s.featuredTitle || 'Vybíráme'), h('a', { class: 'all', href: '#/galerie' }, 'Celá nabídka →')), h('div', { class: 'grid' }, list.map(card)))),
      s.introText && h('section', { class: 'intro' }, h('div', { class: 'wrap' }, h('h2', {}, s.introTitle), paragraphs(s.introText), h('a', { class: 'btn', href: '#/kontakt' }, 'Kontakty a adresa'))),
    ];
  },
  galerie(category) {
    const head = h('div', { class: 'pagehead' }, h('h1', {}, D.shop.catalogTitle || 'Nabídka'), D.shop.catalogText && h('p', {}, D.shop.catalogText));
    if (!D.products.length) return h('div', { class: 'wrap' }, head, h('p', {}, 'Nabídku právě připravujeme.'));
    const categories = [...new Set(D.products.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'cs'));
    const grid = h('div', { class: 'grid' }), info = h('p', { role: 'status' }), more = h('button', { class: 'btn', type: 'button', onclick: () => { shown += PAGE; draw(); } }, 'Zobrazit další');
    let shown = PAGE;
    const box = h('input', { type: 'search', placeholder: 'Hledat', 'aria-label': 'Hledat v nabídce', maxlength: 100, oninput: () => { search = box.value; shown = PAGE; draw(); } });
    box.value = search;
    const chip = (name, text) => h('a', { href: '#/galerie' + (name && '/' + encodeURIComponent(name)), 'aria-current': name === category && 'true' }, text);
    function draw() {
      const words = plain(search).split(/\s+/).filter(Boolean);
      const found = D.products.filter(p => (!category || p.category === category) && words.every(w => haystack(p).includes(w)));
      grid.replaceChildren(...found.slice(0, shown).map(card));
      more.hidden = found.length <= shown;
      info.textContent = found.length ? '' : 'Nic jsme nenašli. Zkuste jiné slovo nebo kategorii.';
    }
    draw();
    return h('div', { class: 'wrap' }, head,
      (categories.length > 1 || D.products.length > 8) && h('div', { class: 'filter' }, categories.length > 1 && h('div', { class: 'chips', role: 'navigation', 'aria-label': 'Kategorie' }, chip('', 'Vše'), categories.map(c => chip(c, c))), D.products.length > 8 && box),
      info, grid, h('div', { class: 'more' }, more));
  },
  dilo(slug) {
    const p = D.products.find(x => x.slug === slug);
    if (!p) return notFound('Tohle už v nabídce není.');
    let v = p.variants.find(x => x.available > 0) || p.variants[0];
    const price = h('div', { class: 'big' }), buy = h('button', { class: 'btn full wide', type: 'button', onclick: add }), said = h('p', { role: 'status' });
    const sizes = h('div', { class: 'sizes', role: 'group', 'aria-label': 'Varianta' });
    function draw() {
      price.textContent = kc(v.price);
      buy.disabled = v.available < 1; buy.textContent = v.available < 1 ? 'Prodáno' : 'Přidat do košíku';
      sizes.replaceChildren(...p.variants.map(x => h('button', { type: 'button', class: x.available < 1 ? 'out' : '', 'aria-pressed': String(x === v), onclick: () => { v = x; said.textContent = ''; draw(); } }, x.label)));
    }
    function add() {
      const c = cart.get(), l = c.find(x => x.id === v.id);
      if ((l ? l.qty : 0) >= v.available) { said.textContent = 'Víc kusů už není k dispozici.'; return; }
      if (l) l.qty++; else c.push({ id: v.id, qty: 1 });
      cart.set(c); said.replaceChildren('V košíku. ', h('a', { href: '#/kosik' }, 'Přejít k objednávce'));
    }
    draw();
    return h('div', { class: 'wrap' }, h('a', { class: 'back', href: '#/galerie' }, '← Zpět do nabídky'), h('div', { class: 'detail' },
      h('div', {}, pic(p, 'detail', true), p.photos.slice(1).map(src => h('span', { class: 'pic' }, h('img', { src: src + '?preset=detail', alt: p.name, loading: 'lazy' })))),
      h('div', {}, h('h1', {}, p.name), h('div', { class: 'meta' }, [byline(p), p.kind].filter(Boolean).join(' · ')), paragraphs(p.description), price,
        p.variants[0].label && [h('div', { class: 'label' }, 'Rozměry'), sizes], buy, said)));
  },
  'o-nas'() {
    const s = D.shop;
    return h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, s.aboutTitle || 'O nás'), s.aboutLead && h('p', {}, s.aboutLead)), h('div', { class: 'facts' }, paragraphs(s.aboutText)));
  },
  kontakt() {
    const s = D.shop, r = (t, x) => x && h('div', {}, h('dt', {}, t), h('dd', { class: 'pre' }, x));
    return h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Kontakt')),
      h('dl', { class: 'facts' }, r('Adresa', s.address), r('Otevírací doba', s.hours), r('Telefon', s.phone && h('a', { href: 'tel:' + s.phone.replace(/\s/g, '') }, s.phone)), r('E-mail', s.email && h('a', { href: 'mailto:' + s.email }, s.email))));
  },
  podminky() { return D.legal.terms ? h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Obchodní podmínky')), h('div', { class: 'article' }, article(D.legal.terms))) : notFound('Stránka neexistuje.'); },
  soukromi() { return D.legal.privacy ? h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Ochrana osobních údajů')), h('div', { class: 'article' }, article(D.legal.privacy))) : notFound('Stránka neexistuje.'); },
  /** Two steps as § 1830a requires: fill in, then confirm. Only the second button sends it. */
  odstoupeni() {
    const o = last.get() || {}, body = h('div', { class: 'article' });
    const input = (label, name, attrs) => h('label', { class: 'f' }, label, h('input', { name, maxlength: 200, ...attrs }));
    function fill(v) {
      const form = h('form', { onsubmit: e => { e.preventDefault(); check(Object.fromEntries(new FormData(form))); } },
        h('p', {}, 'Od smlouvy můžete odstoupit do 14 dnů od převzetí zboží. Důvod uvádět nemusíte.'),
        input('Jméno a příjmení', 'name', { required: true, autocomplete: 'name' }), input('Číslo objednávky', 'orderCode', { required: true, maxlength: 40 }),
        input('E-mail pro potvrzení', 'email', { required: true, type: 'email', autocomplete: 'email' }), input('Poznámka (nepovinná)', 'note', { maxlength: 1000 }),
        h('button', { class: 'btn full wide' }, 'Odstoupit od smlouvy'));
      for (const [k, x] of Object.entries(v)) if (x && form.elements[k]) form.elements[k].value = x;
      body.replaceChildren(form);
    }
    function check(v) {
      const err = h('p', { class: 'err', role: 'alert' }), ok = h('button', { class: 'btn full', type: 'button', onclick: send }, 'Potvrdit odstoupení od smlouvy');
      const rows = [['Jméno a příjmení', v.name], ['Číslo objednávky', v.orderCode], ['E-mail pro potvrzení', v.email], ['Poznámka', v.note]].filter(r => r[1]);
      const list = h('dl', { class: 'facts' }, rows.map(([t, x]) => h('div', {}, h('dt', {}, t), h('dd', {}, x))));
      body.replaceChildren(h('p', {}, 'Zkontrolujte údaje. Odstoupení se odešle až po potvrzení.'), list, err, h('div', { class: 'actions left' }, ok, h('button', { class: 'btn', type: 'button', onclick: () => fill(v) }, 'Upravit údaje')));
      async function send() {
        ok.disabled = true; err.textContent = '';
        try {
          const r = await fetch('/odstoupeni', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) }), j = await r.json();
          if (!r.ok) fail(j.error);
          body.replaceChildren(h('h2', {}, 'Odstoupení jsme přijali'), h('p', {}, `Přijato ${new Date(j.received).toLocaleString('cs-CZ')}. ` + (j.mailed ? `Potvrzení pošleme na ${v.email}.` : 'Tuto stránku si prosím uložte nebo vytiskněte jako potvrzení.')), list,
            h('p', {}, `Zboží pošlete zpět do 14 dnů na adresu ${D.shop.address}.`));
        } catch (x) { err.textContent = x.user ? x.message : 'Odstoupení se nepodařilo odeslat. Zkuste to prosím znovu, nebo ho pošlete e-mailem.'; ok.disabled = false; }
      }
    }
    fill({ orderCode: o.code, email: o.email });
    return h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Odstoupení od smlouvy')), body);
  },
  kosik() {
    const lines = cartLines();
    if (!lines.length) return h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Košík'), h('p', {}, 'Zatím tu nic není.')), h('a', { class: 'btn', href: '#/galerie' }, 'Prohlédnout nabídku'));
    const sum = lines.reduce((a, l) => a + l.v.price * l.qty, 0), total = h('span');
    const field = (label, name, attrs = {}) => h('label', { class: 'f' }, label, h(attrs.area ? 'textarea' : 'input', { name, rows: attrs.area && 3, maxlength: 200, ...attrs, area: undefined }));
    const pick = (name, value, text, checked) => h('label', { class: 'pick' }, h('input', { type: 'radio', name, value, checked }), h('span', {}, text));
    const address = h('div', {}, field('Ulice a číslo', 'street', { autocomplete: 'street-address' }), field('Město', 'city', { autocomplete: 'address-level2' }), field('PSČ', 'zip', { autocomplete: 'postal-code', inputmode: 'numeric', maxlength: 10 }));
    const cash = pick('pay', 'pri-prevzeti', '');
    const err = h('p', { class: 'err', role: 'alert' }), send = h('button', { class: 'btn full wide' }, ORDER);
    const form = h('form', { onsubmit: submit, onchange: sync },
      field('Jméno a příjmení', 'name', { required: true, autocomplete: 'name' }), field('E-mail', 'email', { required: true, type: 'email', autocomplete: 'email' }), field('Telefon', 'phone', { required: true, type: 'tel', autocomplete: 'tel', maxlength: 30 }),
      h('fieldset', {}, h('legend', { class: 'label' }, 'Převzetí'), pick('ship', 'odber', 'Osobní odběr, zdarma', true), pick('ship', 'doruceni', `Doručení po Česku, ${kc(D.deliveryPriceCzk)}`)), address,
      h('fieldset', {}, h('legend', { class: 'label' }, 'Platba'), pick('pay', 'prevod', D.iban ? 'Převodem nebo QR kódem' : 'Bankovním převodem', true), cash),
      err, send, h('p', {}, h('small', {}, D.legal.terms && ['Odesláním objednávky souhlasíte s ', h('a', { href: '#/podminky' }, 'obchodními podmínkami'), '. '], D.legal.privacy && [h('a', { href: '#/soukromi' }, 'Jak zpracováváme osobní údaje')])));
    function sync() {
      const f = new FormData(form), d = f.get('ship') === 'doruceni', noCod = d && D.codFeeCzk === null;
      cash.hidden = noCod;
      if (noCod) form.querySelector('[value=prevod]').checked = true;
      cash.lastChild.textContent = !d ? 'Při převzetí' : D.codFeeCzk > 0 ? `Na dobírku, příplatek ${kc(D.codFeeCzk)}` : 'Na dobírku';
      const cod = d && !noCod && f.get('pay') === 'pri-prevzeti';
      address.hidden = !d; address.querySelectorAll('input').forEach(i => (i.required = d));
      total.textContent = kc(sum + (d ? D.deliveryPriceCzk : 0) + (cod ? D.codFeeCzk : 0));
    }
    async function submit(e) {
      e.preventDefault(); err.textContent = ''; send.disabled = true; send.textContent = 'Odesílám…';
      try {
        const f = Object.fromEntries(new FormData(form));
        const o = await order(lines, f);
        last.set({ ...o, pay: f.pay, ship: f.ship, email: f.email }); cart.set([]); location.hash = '#/hotovo';
      } catch (x) {
        err.textContent = x.user ? x.message : 'Objednávku se nepodařilo odeslat. Zkuste to prosím znovu.';
        send.disabled = false; send.textContent = ORDER; load().catch(() => {});
      }
    }
    const setQty = (id, d) => { cart.set(cart.get().map(l => (l.id === id ? { ...l, qty: l.qty + d } : l)).filter(l => l.qty > 0)); route(); };
    const out = h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Košík')), h('div', { class: 'two' }, h('div', {},
      lines.map(l => h('div', { class: 'row' }, pic(l.p, 'thumb'), h('div', {}, h('h3', {}, l.p.name), l.v.label && h('div', { class: 'meta' }, l.v.label),
        h('span', {}, `${l.qty} ks `), h('button', { class: 'link', type: 'button', onclick: () => setQty(l.v.id, -1) }, l.qty > 1 ? 'ubrat' : 'odebrat'), l.qty < l.v.available && [' ', h('button', { class: 'link', type: 'button', onclick: () => setQty(l.v.id, 1) }, 'přidat')]), h('span', { class: 'price' }, kc(l.v.price * l.qty)))),
      h('div', { class: 'total' }, h('span', {}, 'Celkem'), total)), form));
    sync();
    return out;
  },
  hotovo() {
    const s = D.shop, o = last.get();
    if (!o) return notFound('Žádná nová objednávka tu není.');
    return h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, 'Děkujeme'), h('p', {}, `Objednávku ${o.code} máme. Brzy se ozveme na ${o.email}.`)),
      h('dl', { class: 'facts' }, h('div', {}, h('dt', {}, 'Celkem'), h('dd', {}, kc(o.total))),
        o.pay === 'prevod' && s.bankAccount && [h('div', {}, h('dt', {}, 'Číslo účtu'), h('dd', {}, s.bankAccount)), h('div', {}, h('dt', {}, 'Variabilní symbol'), h('dd', {}, o.code))]),
      o.pay === 'prevod' && D.iban && qrPayment(o),
      h('p', {}, o.pay === 'prevod' ? (s.bankAccount ? 'Zboží připravíme po přijetí platby.' : 'Platební údaje vám pošleme.') : o.ship === 'doruceni' ? 'Zaplatíte dopravci při doručení.' : 'Zaplatíte při převzetí.'));
  },
};
/** Czech QR payment (SPD format). Drawn in the browser, payment details are not sent anywhere. */
function qrPayment(o) {
  const text = `SPD*1.0*ACC:${D.iban}*AM:${o.total.toFixed(2)}*CC:CZK*X-VS:${o.code}*MSG:OBJEDNAVKA ${o.code}`;
  const box = h('div', { class: 'qr' }, h('div', { class: 'label' }, 'QR Platba'));
  const draw = () => {
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    p.setAttribute('d', d); svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR kód pro platbu'); svg.append(p);
    box.append(svg, h('p', {}, 'Naskenujte v bankovní aplikaci. Účet, částka i symbol se vyplní samy.'));
  };
  if (window.qrcode) draw();
  else document.head.append(h('script', { src: '/qrcode.js', onload: draw, onerror: () => box.remove() }));
  return box;
}
const notFound = t => h('div', { class: 'wrap' }, h('div', { class: 'pagehead' }, h('h1', {}, t)), h('a', { class: 'btn', href: '#/galerie' }, 'Zpět do nabídky'));

async function api(query, variables) {
  const r = await fetch('/shop-api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  const j = await r.json();
  if (j.errors) throw new Error(j.errors[0].message);
  return j.data;
}
const fail = m => { throw Object.assign(new Error(m), { user: true }); };
const E = '__typename ...on ErrorResult{errorCode message}';
async function order(lines, f) {
  const { activeOrder } = await api('{activeOrder{state}}');
  if (activeOrder) {
    if (activeOrder.state !== 'AddingItems') await api('mutation{transitionOrderToState(state:"AddingItems"){__typename}}');
    await api('mutation{removeAllOrderLines{__typename}}');
  }
  const soldOut = l => `„${l.p.name}“ už bohužel není v tomto počtu k dispozici. Upravte prosím košík.`;
  for (const l of lines) {
    const r = (await api(`mutation($v:ID!,$q:Int!){addItemToOrder(productVariantId:$v,quantity:$q){${E}}}`, { v: l.v.id, q: l.qty })).addItemToOrder;
    if (r.errorCode === 'INSUFFICIENT_STOCK_ERROR') fail(soldOut(l));
    if (r.errorCode) throw new Error(r.message);
  }
  const parts = f.name.trim().split(/\s+/), last = parts.length > 1 ? parts.pop() : '';
  const c = (await api(`mutation($i:CreateCustomerInput!){setCustomerForOrder(input:$i){${E}}}`, { i: { firstName: parts.join(' '), lastName: last, emailAddress: f.email.trim(), phoneNumber: f.phone } })).setCustomerForOrder;
  if (c.errorCode) throw new Error(c.message);
  const ship = f.ship === 'doruceni';
  await api('mutation($i:CreateAddressInput!){setOrderShippingAddress(input:$i){__typename}}', { i: { fullName: f.name, phoneNumber: f.phone, countryCode: 'CZ', streetLine1: ship ? f.street : 'Osobní odběr', city: ship ? f.city : '', postalCode: ship ? f.zip : '' } });
  const m = (await api('{eligibleShippingMethods{id code}}')).eligibleShippingMethods.find(x => x.code === (ship && f.pay === 'pri-prevzeti' ? 'dobirka' : f.ship));
  if (!m) throw new Error('shipping');
  const sm = (await api(`mutation($s:[ID!]!){setOrderShippingMethod(shippingMethodId:$s){${E}}}`, { s: [m.id] })).setOrderShippingMethod;
  if (sm.errorCode) throw new Error(sm.message);
  const t = (await api(`mutation{transitionOrderToState(state:"ArrangingPayment"){${E}}}`)).transitionOrderToState;
  if (t && t.errorCode) fail('Něco z košíku už není k dispozici. Upravte ho prosím.');
  const o = (await api(`mutation($m:String!){addPaymentToOrder(input:{method:$m,metadata:{}}){${E} ...on Order{code totalWithTax}}}`, { m: f.pay })).addPaymentToOrder;
  if (o.errorCode === 'PAYMENT_DECLINED_ERROR') fail('Něco z košíku se právě vyprodalo nebo změnilo cenu. Zkontrolujte ho prosím a odešlete znovu.');
  if (o.errorCode) throw new Error(o.message);
  return { code: o.code, total: o.totalWithTax / 100 };
}

function route() {
  const [name = '', arg] = location.hash.replace(/^#\/?/, '').split('/');
  const page = Object.hasOwn(pages, name) ? pages[name](decodeURIComponent(arg || '')) : notFound('Stránka neexistuje.');
  $('main').replaceChildren(...[page].flat().filter(Boolean));
  const s = D.shop, links = [['', 'Domů'], ['galerie', s.catalogTitle || 'Nabídka'], s.aboutText && ['o-nas', s.aboutTitle || 'O nás'], ['kontakt', 'Kontakt']].filter(Boolean);
  $('nav').replaceChildren(...links.map(([k, t]) => h('a', { href: '#/' + k, 'aria-current': (k === name || (k === 'galerie' && name === 'dilo')) && 'page' }, t)));
  const title = $('main').querySelector('h1');
  document.title = (name && title ? title.textContent + ' · ' : '') + s.shopName;
}
async function load() {
  const r = await fetch('/katalog.json');
  if (!r.ok) throw new Error('katalog');
  D = await r.json();
  const s = D.shop;
  logo($('logo')); $('notice').textContent = s.notice; $('notice').hidden = !s.notice; drawCart();
  $('footer').replaceChildren(h('span', { class: 'logo' }, s.shopName), h('div', {}, [s.address, s.hours].filter(Boolean).join(' · ')), h('div', {}, [s.phone, s.email].filter(Boolean).join(' · ')), s.seller && h('div', {}, s.seller),
    h('div', { class: 'links' }, D.legal.terms && h('a', { href: '#/podminky' }, 'Obchodní podmínky'), D.legal.privacy && h('a', { href: '#/soukromi' }, 'Ochrana osobních údajů'), h('a', { class: 'btn', href: '#/odstoupeni' }, 'Odstoupit od smlouvy')));
}
addEventListener('hashchange', () => { if (!D) return; route(); scrollTo(0, 0); $('main').focus({ preventScroll: true }); });
load().then(route).catch(() => $('main').replaceChildren(h('p', { class: 'wrap loading' }, 'Obchod se nepodařilo načíst. Obnovte prosím stránku.')));
