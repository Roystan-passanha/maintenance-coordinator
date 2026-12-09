import { STAGES, stageName, OPEN, REASONS, PAY, can, moveTo, pad, isoDate, hhmm, slotStart, detectService, missing, linesTotal, jobTotal, partsCost, clashes, isRepeat, alerts, metrics, blankJob, DECLINE, due, pay, settle, cashToCollect, makeBrief, nextStep, workerNotices, forWorker, nextReminder, receivables, contractValue, REMIND_DAYS, DAY, skilled, busyWith, freeSlots, dayPlan, suggest } from './logic.js';
import { ENQUIRIES } from './sample.js';
import { load, save, reset } from './store.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) n.append(k); return n; };
let state = load();
const ui = { tab: 'inbox', chat: '', enquiry: 0, track: '', user: null, fails: 0, lockedUntil: 0 };
// what this tab is looking at. Kept per tab, so an agent and a service person can each be signed in side by side.
const view = { role: 'agent', agent: 'a1', worker: 'w1', job: '' };

// ---------- lookups and small helpers ----------
const customer = id => state.customers.find(c => c.id === id);
const worker = id => state.workers.find(w => w.id === id);
const service = id => state.services.find(s => s.id === id);
const jobById = id => state.jobs.find(j => j.id === id);
const jobsOf = cid => state.jobs.filter(j => j.customer === cid).sort((a, b) => b.createdAt - a.createdAt);
const currentJob = cid => jobsOf(cid).find(j => OPEN.has(j.status)) || jobsOf(cid)[0] || null;
const money = v => `${state.currency} ${(Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const first = name => String(name || '').split(' ')[0];
const me = () => (view.role === 'worker' ? worker(view.worker).name : view.role === 'customer' ? 'Customer' : (state.agents.find(a => a.id === view.agent) || state.agents[0]).name);
const day = t => { const d = new Date(t), today = isoDate(Date.now()), that = isoDate(t); return that === today ? 'Today' : that === isoDate(Date.now() - 86400e3) ? 'Yesterday' : that === isoDate(Date.now() + 86400e3) ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
const stamp = t => `${day(t)}, ${hhmm(t)}`;
const slotText = j => (j.schedule ? `${day(slotStart(j))} at ${j.schedule.time}` : 'Not booked');
const pill = j => el('span', { className: `pill pill--${j.status}`, textContent: stageName(j.status) });
const trackLink = j => `${location.origin}${location.pathname}#track=${j.id}`;

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3000); }
// Two tabs can be open at once (an agent and a service person). Before saving, anything the other tab changed
// and this tab did not touch is taken from the other tab, record by record, so neither side overwrites the other.
let base = {};
const LISTS = ['jobs', 'customers', 'workers', 'services', 'agents'];
function remember() { base = {}; for (const k of LISTS) for (const x of state[k]) base[`${k}:${x.id}`] = JSON.stringify(x); for (const [c, list] of Object.entries(state.chats)) base[`chat:${c}`] = list.length; }
function takeIn(fresh) {
  for (const k of LISTS) { const mine = new Map(state[k].map(x => [x.id, x])), ids = new Set(fresh[k].map(x => x.id));
    state[k] = [...fresh[k].map(x => (mine.has(x.id) && JSON.stringify(mine.get(x.id)) !== base[`${k}:${x.id}`] ? mine.get(x.id) : x)), ...state[k].filter(x => !ids.has(x.id))]; }
  for (const [c, list] of Object.entries(fresh.chats)) { const own = (state.chats[c] || []).slice(base[`chat:${c}`] || 0); state.chats[c] = [...list, ...own.filter(m => !list.some(x => x.at === m.at && x.text === m.text))]; }
  state.seq = { c: Math.max(state.seq.c, fresh.seq.c), j: Math.max(state.seq.j, fresh.seq.j) }; state.access = fresh.access || [];
}
function commit() { if (ui.stale) { takeIn(load()); ui.stale = false; } const ok = save(state); remember(); if (!ok) toast('This browser could not save the change. Storage may be full of photos.'); render(); }
const log = (job, text, kind = 'note', who = me()) => job.timeline.push({ at: Date.now(), who, text, kind });
const say = (cid, from, text) => { (state.chats[cid] = state.chats[cid] || []).push({ from, text, at: Date.now() }); };
/** Change a job's stage, record it, and tell the customer when they would want to know. */
function move(job, action, note, tell, kind = 'status') {
  job.status = moveTo(action);
  log(job, note, kind);
  if (tell) say(job.customer, 'system', tell);
}

// ---------- dialog ----------
const dlg = $('dlg');
function openDialog(title, body) { $('dlg-title').textContent = title; $('dlg-body').replaceChildren(body); if (!dlg.open) dlg.showModal(); }
$('dlg-x').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const field = (label, input) => el('label', { className: 'field' }, label, input);
const input = (value, props = {}) => el('input', { type: 'text', value: value ?? '', ...props });
const select = (list, value, props = {}) => { const s = el('select', props, list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = value ?? ''; return s; };
const button = (text, fn, kind = '') => { const b = el('button', { type: 'button', className: `btn ${kind}`, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
/** A short form in the dialog. fields: [[label, node]], onOk returns false to keep it open. */
function ask(title, fields, okText, onOk) {
  const err = el('p', { className: 'note note--late', hidden: true });
  const ok = button(okText, () => { const r = onOk(); if (typeof r === 'string') { err.textContent = r; err.hidden = false; return; } dlg.close(); commit(); }, 'btn--primary');
  openDialog(title, el('div', { className: 'form' }, fields.map(([l, n]) => (l ? field(l, n) : n)), err, el('div', { className: 'row', style: 'justify-content:flex-end' }, button('Cancel', () => dlg.close()), ok)));
}

function addPhoto(job, kind) {
  $('photo-file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 520 / Math.max(img.width, img.height)), c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      job.photos.push({ kind, data: c.toDataURL('image/jpeg', 0.72), at: Date.now(), by: me() });
      log(job, `Added a "${kind}" photo.`, 'photo');
      commit();
    } catch (err) { toast('That picture could not be read. Try a JPG or PNG.'); }
  };
  $('photo-file').click();
}
const photoStrip = job => (job.photos.length ? el('div', { className: 'photos' }, job.photos.map(p => el('figure', {}, el('img', { src: p.data, alt: `${p.kind} photo` }), `${p.kind} · ${hhmm(p.at)}`))) : el('p', { className: 'muted small', textContent: 'No photos yet.' }));
const timeline = list => el('ul', { className: 'timeline' }, [...list].sort((a, b) => b.at - a.at).map(t => el('li', {}, t.text, el('time', { textContent: `${stamp(t.at)} · ${t.who}` }))));

// ---------- agent: inbox ----------
function newEnquiry() {
  const e = ENQUIRIES[ui.enquiry++ % ENQUIRIES.length], now = Date.now();
  let c = state.customers.find(x => x.phone === e.phone);
  if (!c) { c = { id: `C-${pad(++state.seq.c)}`, name: e.name, phone: e.phone, address: '', createdAt: now }; state.customers.push(c); }
  const svc = detectService(e.text, state.services);
  const j = { ...blankJob(), id: `J-${pad(++state.seq.j)}`, customer: c.id, service: svc ? svc.id : '', title: svc ? svc.name : 'New request', desc: e.text, createdAt: now, agent: view.agent };
  j.timeline.push({ at: now, who: 'System', text: `Request received on WhatsApp. Job ${j.id} opened for ${c.name} (${c.id}).` + (svc ? ` Looks like: ${svc.name}.` : ''), kind: 'status' });
  state.jobs.push(j);
  say(c.id, 'customer', e.text);
  ui.chat = c.id; ui.tab = 'inbox'; ui.pane = 'chat';
  commit();
  toast(`New WhatsApp message from ${c.name}. ${j.id} created.`);
}
/** The demo's stand-in for the customer typing on WhatsApp. The tool reads the reply for an address or a service. */
function customerSays(cid, text) {
  const c = customer(cid), j = currentJob(cid);
  say(cid, 'customer', text);
  if (j && OPEN.has(j.status)) {
    if (!c.address && /\b(flat|villa|apartment|apt|building|tower|street|block|room)\b/i.test(text)) { c.address = text.trim(); log(j, `Address taken from the customer's message: ${c.address}`, 'note', 'System'); }
    if (!j.service) { const svc = detectService(text, state.services); if (svc) { j.service = svc.id; j.title = svc.name; log(j, `Service worked out from the message: ${svc.name}.`, 'note', 'System'); } }
    if (!j.desc || j.desc.length < 12) j.desc = (j.desc ? j.desc + ' ' : '') + text.trim();
    if (j.status === 'quoted' && /^\s*(yes|ok|okay|confirm|go ahead|please go ahead|sure)\b/i.test(text)) { j.quote.acceptedAt = Date.now(); j.status = 'confirmed'; log(j, 'Customer accepted the quote on WhatsApp.', 'status', c.name); }
  }
  commit();
}
function quickReplies(c, j) {
  const out = [];
  if (!j) return out;
  const need = missing(c, j);
  if (j.status === 'new' && need.length) out.push(['Ask for details', `Thank you for contacting ${state.company}. To give you a price I need ${need.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`]);
  if (j.status === 'new' && !need.length) out.push(['Acknowledge', `Thanks ${first(c.name)}, I have all I need. I am preparing your quote now.`]);
  if (j.status === 'quoted') out.push(['Remind about quote', `Hi ${first(c.name)}, your quote of ${money(jobTotal(j))} is ready. Reply YES to confirm, or open ${trackLink(j)}`]);
  if (j.status === 'scheduled') out.push(['Send booking', `${worker(j.schedule.worker).name} is booked for ${slotText(j)}. Follow your job here: ${trackLink(j)}`]);
  if (j.status === 'done') out.push(['Ask for rating', `The work is finished. We would value your rating: ${trackLink(j)}`]);
  out.push(['Tracking link', `You can follow job ${j.id} here: ${trackLink(j)}`]);
  return out;
}
function inbox() {
  const chats = state.customers.filter(c => (state.chats[c.id] || []).length || jobsOf(c.id).length).map(c => { const list = state.chats[c.id] || [], last = list[list.length - 1]; return { c, last, at: last ? last.at : (currentJob(c.id) || { createdAt: 0 }).createdAt }; }).sort((a, b) => b.at - a.at);
  if (!ui.chat || !customer(ui.chat)) ui.chat = chats.length ? chats[0].c.id : '';
  const c = customer(ui.chat), j = c ? currentJob(c.id) : null;
  const list = el('div', { className: 'pane pane--list' }, el('div', { className: 'pane__head' }, el('strong', { textContent: 'WhatsApp inbox' }), button('New enquiry', newEnquiry, 'btn--primary btn--small')),
    el('div', { className: 'pane__body chatlist' }, chats.map(({ c: x, last }) => { const cj = currentJob(x.id); const b = el('button', { className: x.id === ui.chat ? 'is-on' : '' }, el('span', { className: 'chatlist__top' }, el('strong', { textContent: x.name }), cj ? pill(cj) : null), el('span', { className: 'chatlist__last', textContent: last ? `${last.from === 'agent' ? 'You: ' : ''}${last.text}` : 'No messages' }), el('span', { className: 'muted small', textContent: `${x.id} · ${x.phone}` })); b.addEventListener('click', () => { ui.chat = x.id; ui.pane = 'chat'; render(); window.scrollTo(0, 0); }); return b; })));
  if (!c) return el('div', { className: 'desk desk--list' }, list, el('div', { className: 'pane' }, el('p', { className: 'muted', style: 'padding:16px', textContent: 'No chats yet. Press "New enquiry".' })));

  const msgs = state.chats[c.id] || [];
  const thread = el('div', { className: 'pane__body thread' }, msgs.length ? msgs.map(m => el('div', { className: `msg msg--${m.from}` }, m.text, el('time', { textContent: stamp(m.at) }))) : el('div', { className: 'msg msg--system', textContent: 'No messages in this chat yet.' }));
  const text = input('', { placeholder: 'Type a message to the customer', ariaLabel: 'Message to the customer' });
  const send = () => { if (!text.value.trim()) return; say(c.id, 'agent', text.value.trim()); if (j) log(j, `Message to customer: ${text.value.trim()}`, 'message'); commit(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const demo = input('', { placeholder: 'Customer says (demo): type their reply, for example an address or YES', ariaLabel: 'Customer reply, demo' });
  const sendDemo = () => { if (demo.value.trim()) customerSays(c.id, demo.value.trim()); };
  demo.addEventListener('keydown', e => { if (e.key === 'Enter') sendDemo(); });
  const go = p => { ui.pane = p; render(); window.scrollTo(0, 0); };
  const chat = el('div', { className: 'pane pane--chat' }, el('div', { className: 'pane__head' }, button('‹ Chats', () => go('list'), 'btn--small only-phone'), el('div', { style: 'flex:1;min-width:0' }, el('strong', { textContent: c.name }), el('div', { className: 'muted small', textContent: `${c.id} · ${c.phone} · ${jobsOf(c.id).length} job${jobsOf(c.id).length === 1 ? '' : 's'} on record` })), j ? button('Job details ›', () => go('job'), 'btn--small btn--primary only-phone') : null), thread,
    el('div', { className: 'composer' }, el('div', { className: 'quick' }, quickReplies(c, j).map(([label, body]) => { const b = el('button', { type: 'button', textContent: label, title: body }); b.addEventListener('click', () => { text.value = body; text.focus(); }); return b; })),
      el('div', { className: 'composer__row' }, text, button('Send', send, 'btn--primary')), el('div', { className: 'composer__row demo-row' }, demo, button('Customer sends', sendDemo))));
  requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
  return el('div', { className: `desk desk--${ui.pane || 'list'}` }, list, chat, el('div', { className: 'pane pane--job' }, el('div', { className: 'pane__head only-phone' }, button('‹ Chat', () => go('chat'), 'btn--small'), el('strong', { textContent: c.name }), button('All chats', () => go('list'), 'btn--small')), el('div', { className: 'pane__body' }, j ? jobPanel(j) : el('p', { className: 'muted', style: 'padding:16px', textContent: 'No job for this customer.' }))));
}

// ---------- agent: the job panel ----------
function editCustomer(c) {
  const n = input(c.name), p = input(c.phone, { type: 'tel' }), a = el('textarea', { value: c.address || '' }), k = input(c.contract ? c.contract.no : '', { placeholder: 'Leave empty for a one-off customer' }), u = input(c.contract ? c.contract.until : '', { type: 'date' });
  ask(`Customer ${c.id}`, [['Name', n], ['Phone', p], ['Address (building, flat, area)', a], ['Annual contract number', k], ['Contract valid until', u]], 'Save', () => { if (!n.value.trim()) return 'Type the customer\'s name.'; if (k.value.trim() && !u.value) return 'Give the date the contract runs until.'; Object.assign(c, { name: n.value.trim(), phone: p.value.trim(), address: a.value.trim(), contract: k.value.trim() ? { no: k.value.trim(), until: u.value } : null }); });
}
function jobPanel(j) {
  const c = customer(j.customer), role = 'agent', need = missing(c, j), history = jobsOf(c.id).filter(x => x.id !== j.id);
  const svc = select([['', 'Choose a service'], ...state.services.map(s => [s.id, `${s.name} (${money(s.price)})`])], j.service, { ariaLabel: 'Service' });
  svc.addEventListener('change', () => { j.service = svc.value; j.title = svc.value ? service(svc.value).name : 'New request'; log(j, `Service set to ${j.title}.`); commit(); });
  const desc = el('textarea', { value: j.desc, placeholder: 'What is the problem?', ariaLabel: 'Problem description' });
  desc.addEventListener('change', () => { j.desc = desc.value.trim(); commit(); });
  const parts = [];

  parts.push(el('div', { className: 'job__head' }, el('div', {}, el('h2', { textContent: `${j.id} · ${j.title}` }), el('div', { className: 'muted small', textContent: `Opened ${stamp(j.createdAt)}` })), pill(j)));
  if (isRepeat(j, state.jobs)) parts.push(el('p', { className: 'note note--late', textContent: 'Call-back: this customer had the same service finished in the last 30 days. Check the earlier job before quoting.' }));
  parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Customer' }), el('dl', { className: 'kv' }, el('dt', { textContent: 'Name' }), el('dd', { textContent: `${c.name} (${c.id})` }), el('dt', { textContent: 'Phone' }), el('dd', { textContent: c.phone }), el('dt', { textContent: 'Address' }), el('dd', { textContent: c.address || 'Not given yet' }), el('dt', { textContent: 'Type' }), el('dd', {}, c.contract ? (c.contract.until >= isoDate(Date.now()) ? `Annual contract ${c.contract.no}, valid until ${c.contract.until}` : `Contract ${c.contract.no} ended ${c.contract.until}`) : 'One-off customer, pays per job'),
    history.length ? [el('dt', { textContent: 'History' }), el('dd', {}, history.slice(0, 3).map(h => el('div', {}, `${h.id} · ${h.title} · ${stageName(h.status)} · ${day(h.createdAt)}`)))] : null), el('div', { className: 'row' }, button('Edit customer', () => editCustomer(c), 'btn--small'))));
  parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Request' }), svc, desc, need.length && j.status === 'new' ? el('p', { className: 'note note--warn', textContent: `Still to find out: ${need.join('; ')}.` }) : null));

  // quote
  if (!['cancelled'].includes(j.status)) {
    const editable = can(j, 'quote', role);
    const lines = j.quote ? j.quote.lines : (j.draft = j.draft || (j.service ? [{ name: service(j.service).name, qty: 1, price: service(j.service).price }] : []));
    const table = el('table', { className: 'lines' }, el('thead', {}, el('tr', {}, el('th', { textContent: 'Item' }), el('th', { className: 'num', textContent: 'Qty' }), el('th', { className: 'num', textContent: 'Price' }), el('th', {}))),
      el('tbody', {}, lines.map((l, i) => editable ? el('tr', {}, el('td', {}, Object.assign(input(l.name, { ariaLabel: 'Item' }), { onchange(e) { l.name = e.target.value; commit(); } })), el('td', {}, Object.assign(input(l.qty, { type: 'number', min: 1, className: 'n', ariaLabel: 'Quantity' }), { onchange(e) { l.qty = Math.max(1, Number(e.target.value) || 1); commit(); } })),
        el('td', {}, Object.assign(input(l.price, { type: 'number', min: 0, className: 'n', ariaLabel: 'Price' }), { onchange(e) { l.price = Math.max(0, Number(e.target.value) || 0); commit(); } })), el('td', {}, button('✕', () => { lines.splice(i, 1); commit(); }, 'btn--quiet btn--small')))
        : el('tr', {}, el('td', { textContent: l.name }), el('td', { className: 'num', textContent: l.qty }), el('td', { className: 'num', textContent: money(l.price) }), el('td', {})))));
    const add = select([['', 'Add an item from the price list'], ...state.services.map(s => [s.id, `${s.name} (${money(s.price)})`]), ['custom', 'Other item']], '', { ariaLabel: 'Add an item' });
    add.addEventListener('change', () => { if (!add.value) return; const s = service(add.value); lines.push(s ? { name: s.name, qty: 1, price: s.price } : { name: 'Other', qty: 1, price: 0 }); commit(); });
    const extras = (j.extra || []).map(e => { if (e.status !== 'pricing') return el('p', { className: `note note--${e.status === 'approved' ? 'ok' : e.status === 'pending' ? 'warn' : 'info'}`, textContent: `Extra work: ${e.desc}, ${money(e.price)}. ${e.status === 'pending' ? 'Waiting for the customer.' : e.status === 'approved' ? 'Approved by the customer.' : 'Declined by the customer.'}` });
      const p = input('', { type: 'number', min: 0, placeholder: `Price (${state.currency})`, ariaLabel: 'Price for the extra work' });
      return el('div', { className: 'note note--late pricebox' }, el('strong', { textContent: 'Found on site, needs a price' }), el('span', { textContent: e.desc }), el('div', { className: 'composer__row' }, p, button('Send to customer', () => { if (!(Number(p.value) > 0)) return toast('Type a price for the extra work.'); e.price = Number(p.value); e.status = 'pending'; log(j, `Extra work priced at ${money(e.price)} and sent to the customer: ${e.desc}.`, 'price'); say(c.id, 'agent', `${j.schedule ? worker(j.schedule.worker).name : 'Our service person'} found extra work: ${e.desc}. The price is ${money(e.price)}. Please approve or decline here: ${trackLink(j)}`); commit(); }, 'btn--primary btn--small'))); });
    parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Quote' }), lines.length ? table : el('p', { className: 'muted small', textContent: 'Choose a service above, or add an item.' }), editable ? add : null, extras,
      el('div', { className: 'total' }, el('span', { textContent: 'Total' }), el('span', { textContent: money(linesTotal(lines) + (j.extra || []).filter(e => e.status === 'approved').reduce((a, e) => a + e.price, 0)) })),
      el('div', { className: 'row' },
        editable ? button(j.status === 'quoted' ? 'Send updated quote' : 'Send quote on WhatsApp', () => { if (!lines.length || linesTotal(lines) <= 0) return toast('Add at least one priced item first.'); if (need.length) return toast(`Still to find out: ${need.join('; ')}.`);
          j.quote = { lines: lines.map(l => ({ ...l })), sentAt: Date.now(), acceptedAt: 0 }; delete j.draft; move(j, 'quote', `Quote sent: ${money(linesTotal(lines))}.`, '', 'quote'); settle(j);
          say(c.id, 'agent', `Hi ${first(c.name)}, your quote for ${j.title}:\n${lines.map(l => `• ${l.name} x ${l.qty}: ${money(l.qty * l.price)}`).join('\n')}\nTotal: ${money(linesTotal(lines))}\nReply YES to confirm, or open ${trackLink(j)}`); commit(); }, 'btn--primary') : null,
        j.status === 'quoted' ? button('Customer accepts (demo)', () => customerSays(c.id, 'Yes, please go ahead.')) : null,
        can(j, 'cover', role) && c.contract && c.contract.until >= isoDate(Date.now()) ? button('Covered by contract, confirm visit', () => { if (!lines.length) return toast('Choose the service first.'); if (need.length) return toast(`Still to find out: ${need.join('; ')}.`);
          j.quote = { lines: lines.map(l => ({ ...l })), sentAt: Date.now(), acceptedAt: Date.now() }; delete j.draft; j.billing = 'contract'; move(j, 'cover', `Covered by annual contract ${c.contract.no}. No charge to the customer. Visit value ${money(linesTotal(lines))}.`, `Hi ${first(c.name)}, this visit is covered by your annual contract ${c.contract.no}. There is nothing to pay. We will book it now.`, 'payment'); settle(j); commit(); }) : null),
      j.billing === 'contract' ? el('p', { className: 'note note--info', textContent: `Covered by the annual contract. The customer pays only for approved extra work. Visit value for accounts: ${money(contractValue(j))}.` }) : null));
  }

  // assign
  if (can(j, 'schedule', role) || j.schedule) {
    const s = j.schedule || {}, wsel = select([['', 'Choose a service person'], ...state.workers.map(w => [w.id, `${w.name} · ${w.skill}${w.off ? ' (not available today)' : ''}`])], s.worker, { ariaLabel: 'Service person' });
    const d = input(s.date || isoDate(Date.now()), { type: 'date', ariaLabel: 'Date' }), t = input(s.time || '', { type: 'time', ariaLabel: 'Start time', step: 900 }), mins = input(s.mins || (j.service ? service(j.service).mins : 60), { type: 'number', min: 15, step: 15, ariaLabel: 'Minutes' });
    const warn = el('p', { className: 'note note--late', hidden: true });
    const check = () => { const hit = wsel.value && t.value && d.value ? busyWith(state, wsel.value, d.value, t.value, Number(mins.value) || 60, j.id) : []; warn.hidden = !hit.length; if (hit.length) warn.textContent = `${worker(wsel.value).name} has ${hit.map(h => `${h.id} at ${h.schedule.time}`).join(' and ')} then (with ${DAY.travel} minutes for travel). Choose another time or person.`; };
    for (const n of [wsel, d, t, mins]) n.addEventListener('change', check);
    check();
    const editable = can(j, 'schedule', role);
    for (const n of [wsel, d, t, mins]) n.disabled = !editable;
    parts.push(el('div', { className: 'sect' }, el('h4', { textContent: j.status === 'revisit' ? 'Book the next visit' : 'Assign' }), j.status === 'revisit' ? el('p', { className: 'note note--warn', textContent: `Must come again: ${j.revisitReason}.` }) : null,
      editable && j.status !== 'scheduled' ? [el('span', { className: 'muted small', textContent: 'Free now, right trade first. Click one to fill the form:' }), slotChips(j, x => { wsel.value = x.worker; d.value = x.date; t.value = x.time; check(); })] : null,
      wsel, el('div', { className: 'grid2' }, field('Date', d), field('Start time', t)), field('Minutes allowed', mins), warn,
      editable ? el('div', { className: 'row' }, button(j.status === 'scheduled' ? 'Change booking' : 'Assign and tell the customer', () => { const err = bookJob(j, wsel.value, d.value, t.value, Number(mins.value) || 60); if (err) return toast(err); const w = worker(wsel.value); commit(); toast(`${w.name} has been sent ${j.id}. You will see when it is accepted.`); }, 'btn--primary'), button('Open the schedule', () => { ui.tab = 'schedule'; ui.calDate = d.value || isoDate(Date.now()); if (j.status !== 'scheduled') ui.pick = j.id; render(); })) : null));
  }
  if (j.declined && j.status === 'confirmed') parts.splice(parts.length - 1, 0, el('p', { className: 'note note--late', textContent: `${worker(j.declined.by).name} cannot take this job: ${j.declined.reason}. Assign someone else.` }));
  if (j.schedule && OPEN.has(j.status)) parts.push(briefPanel(j));

  // field record
  if (j.visits.length || j.photos.length || j.parts.length || j.signoff) parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'From the field' }), photoStrip(j),
    j.parts.length ? el('div', { className: 'small' }, el('div', { textContent: `Parts used (type what each cost you). Parts cost ${money(partsCost(j))}.` }), j.parts.map(p => el('div', { className: 'partrow' }, el('span', { textContent: `${p.name} x ${p.qty || 1}` }), Object.assign(input(p.cost || '', { type: 'number', min: 0, placeholder: 'Cost', ariaLabel: `Cost of ${p.name}` }), { onchange(e) { p.cost = Math.max(0, Number(e.target.value) || 0); commit(); } })))) : null,
    j.signoff ? el('p', { className: 'small', textContent: `Signed off by ${j.signoff.name}, ${stamp(j.signoff.at)}.` }) : null,
    j.visits.length > 1 ? el('p', { className: 'small', textContent: `${j.visits.length} visits so far.` }) : null,
    j.rating ? el('p', { className: 'note note--ok', textContent: `Customer rating: ${j.rating.stars} out of 5${j.rating.comment ? `. "${j.rating.comment}"` : ''}` }) : null));

  // payment and closing
  if (j.quote && !['new', 'quoted', 'cancelled'].includes(j.status)) {
    const p = j.payment, owes = due(j), w = j.schedule ? worker(j.schedule.worker) : null, wn = w ? w.name : 'The service person';
    parts.push(el('div', { className: 'sect' }, el('h4', { textContent: ['done', 'closed'].includes(j.status) ? 'Payment and closing' : 'Payment' }),
      j.billing === 'contract' && jobTotal(j) <= 0 ? el('p', { className: 'note note--info', textContent: j.accounts ? `Covered by contract. Sent to accounts ${stamp(j.accounts.at)} by ${j.accounts.by}.` : 'Covered by contract. Nothing to collect from the customer. Send the finished visit to accounts.' }) : owes <= 0 ? el('p', { className: 'note note--ok', textContent: `Paid in full: ${money(p.amount)}, ${p.method.toLowerCase()}.` }) : el('p', { className: 'note note--warn', textContent: `${money(owes)} still to pay.${p.amount ? ` ${money(p.amount)} received so far.` : ''}` }),
      owes > 0 ? el('p', { className: 'note note--info', textContent: p.choice === 'cash' ? `Customer will pay cash. ${wn} is shown ${money(owes)} to collect, and nothing else about the price.` : p.choice === 'online' ? `Customer chose to pay online. ${wn} is told not to collect money.` : `Customer has not chosen how to pay. ${wn} is told not to collect money.` }) : null,
      owes > 0 && p.reminders.length ? el('p', { className: 'small', textContent: `Payment link sent ${p.reminders.length} time${p.reminders.length === 1 ? '' : 's'}, last ${stamp(p.reminders[p.reminders.length - 1].at)}. ${p.linkSeenAt ? `Customer opened it ${stamp(p.linkSeenAt)}.` : 'Customer has not opened it.'}` }) : null,
      p.held ? el('p', { className: 'note note--warn', textContent: `${worker(p.held.by).name} is holding ${money(p.held.amount)} in cash since ${stamp(p.held.at)}.` }) : null,
      j.status === 'done' && !j.photos.some(x => x.kind === 'after') ? el('p', { className: 'note note--warn', textContent: 'No "after" photo was uploaded for this job.' }) : null,
      el('div', { className: 'row' },
        p.held ? button('Cash handed in', () => { log(j, `${worker(p.held.by).name} handed in ${money(p.held.amount)} in cash.`, 'payment'); p.held = null; commit(); }, 'btn--primary') : null,
        owes > 0 && j.doneAt && !p.held ? button(remindLabel(p.reminders.length), () => { sendPayLink(j); commit(); toast('Message sent on WhatsApp.'); }, (nextReminder(j, Date.now()) || {}).isDue ? 'btn--primary' : '') : null,
        j.billing === 'contract' && j.doneAt && !j.accounts ? button('Send to accounts', () => { sendToAccounts(j); commit(); }, 'btn--primary') : null,
        owes > 0 && p.choice !== 'cash' ? button('Customer will pay cash', () => { p.choice = 'cash'; log(j, `Customer will pay cash. ${wn} was told the amount to collect.`, 'payment'); commit(); }) : null,
        owes > 0 && p.choice === 'cash' ? button('Customer will pay online', () => { p.choice = 'online'; log(j, 'Customer will pay online. Cash collection cancelled.', 'payment'); commit(); }) : null,
        owes > 0 ? button('Record payment', () => { const m = select(PAY.map(x => [x, x]), 'Bank transfer'), a = input(owes, { type: 'number', min: 0 }); ask('Record payment', [['Paid by', m], ['Amount', a]], 'Save', () => { if (!(Number(a.value) > 0)) return 'Type the amount received.'; pay(j, m.value, Number(a.value), Date.now()); log(j, `Payment recorded: ${money(Number(a.value))} by ${m.value.toLowerCase()}.`, 'payment'); }); }) : null,
        can(j, 'close', role) ? button('Close the job', () => { j.closedAt = Date.now(); move(j, 'close', 'Job closed by the agent.', `Job ${j.id} is complete. Thank you for choosing ${state.company}.`); commit(); }, 'btn--primary') : null,
        can(j, 'reopen', role) ? button('Needs another visit', () => { const r = select(REASONS.map(x => [x, x]), REASONS[0]), n = input('', { placeholder: 'What still needs doing?' }); ask('Send back for another visit', [['Reason', r], ['Note', n]], 'Reopen', () => { j.revisitReason = r.value; j.doneAt = 0; move(j, 'reopen', `Reopened for another visit: ${r.value}. ${n.value}`.trim()); }); }) : null)));
  }
  if (can(j, 'cancel', role)) parts.push(el('div', { className: 'row' }, button('Cancel this job', b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to cancel the job'; return; } move(j, 'cancel', 'Job cancelled by the agent.'); commit(); }, 'btn--danger btn--small'),
    el('a', { className: 'btn btn--small', href: trackLink(j), target: '_blank', rel: 'noopener', textContent: 'Open customer page' }),
    button('Copy tracking link', async () => { try { await navigator.clipboard.writeText(trackLink(j)); toast('Tracking link copied.'); } catch (e) { toast(trackLink(j)); } }, 'btn--small')));
  parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Full record' }), timeline(j.timeline)));
  return el('div', { className: 'job' }, parts);
}

/** What the service person has been told for this job: acceptance, tools, and messages both ways. */
function briefPanel(j) {
  const w = worker(j.schedule.worker), b = j.brief || { tools: [], parts: [] }, now = Date.now();
  const fresh = j.thread.filter(m => m.from === 'worker' && !m.seenAt);
  const tool = input('', { placeholder: 'Add a tool or item to bring', ariaLabel: 'Add a tool' });
  const addTool = () => { const name = tool.value.trim(); if (!name) return; if (!j.brief) j.brief = b; if (b.tools.some(t => t.name.toLowerCase() === name.toLowerCase())) return toast('That is already on the list.'); b.tools.push({ name, state: '', added: true }); j.thread.push({ from: 'agent', text: `Also bring: ${name}.`, at: Date.now(), seenAt: 0 }); log(j, `Tool added for ${w.name}: ${name}.`, 'tools'); commit(); };
  tool.addEventListener('keydown', e => { if (e.key === 'Enter') addTool(); });
  const text = input('', { placeholder: `Message to ${first(w.name)}, for example gate code or parking`, ariaLabel: 'Message to the service person' });
  const send = () => { const v = text.value.trim(); if (!v) return; j.thread.push({ from: 'agent', text: v, at: Date.now(), seenAt: 0 }); log(j, `Message to ${w.name}: ${v}`, 'message'); commit(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const box = el('div', { className: 'sect' }, el('h4', { textContent: `What ${first(w.name)} has been told` }),
    j.status === 'scheduled' ? (j.ack ? el('p', { className: 'note note--ok', textContent: `${w.name} accepted the job, ${stamp(j.ack.at)}.` }) : el('p', { className: 'note note--warn', textContent: `${w.name} has not opened this job yet. Sent ${stamp(j.schedule.assignedAt || now)}.` })) : null,
    el('ul', { className: 'tools tools--office' }, b.tools.map((t, i) => el('li', {}, el('span', { textContent: t.name }), el('span', { className: `tag tag--${t.state || 'none'}`, textContent: t.state === 'packed' ? 'Has it' : t.state === 'missing' ? 'Does not have it' : 'Not checked' }), button('✕', () => { b.tools.splice(i, 1); log(j, `Tool removed from the list: ${t.name}.`, 'tools'); commit(); }, 'btn--quiet btn--small')))),
    b.parts.length ? el('p', { className: 'muted small', textContent: `Parts that may be needed: ${b.parts.join(', ')}.` }) : null,
    el('div', { className: 'composer__row' }, tool, button('Add', addTool, 'btn--small')),
    j.thread.length ? el('div', { className: 'thread thread--mini' }, j.thread.map(m => el('div', { className: `msg ${m.from === 'agent' ? 'msg--agent' : ''}` }, m.text, el('time', { textContent: m.from === 'agent' ? `${stamp(m.at)} · ${m.seenAt ? `seen ${hhmm(m.seenAt)}` : 'not seen yet'}` : `${first(w.name)} · ${stamp(m.at)}${fresh.includes(m) ? ' · new' : ''}` })))) : null,
    el('div', { className: 'composer__row' }, text, button('Send', send, 'btn--primary btn--small')),
    el('p', { className: 'muted small', textContent: `${first(w.name)} sees the customer's name and address, the problem, the work to do, this list and these messages. The phone number, the chat, prices and payments stay with you.` }));
  if (fresh.length) { fresh.forEach(m => { m.seenAt = now; }); save(state); }
  return box;
}

// ---------- agent: schedule ----------
/** Book or re-book a job. Returns a sentence when the slot cannot be used, or nothing when it is booked. */
function bookJob(j, wid, date, time, mins) {
  const w = worker(wid), now = Date.now();
  if (!w || !date || !time) return 'Choose a service person, a date and a start time.';
  if (w.off && date === isoDate(now)) return `${w.name} marked themselves not available today. Pick someone else or another day.`;
  const hit = busyWith(state, wid, date, time, mins, j.id);
  if (hit.length) { const next = freeSlots(state, wid, date, mins, now, j.id).find(t => t > time); return `${w.name} has ${hit.map(h => `${h.id} at ${h.schedule.time}`).join(' and ')}. Jobs need ${DAY.travel} minutes between them for travel.${next ? ` Next free start that day: ${next}.` : ' No free start left that day.'}`; }
  const was = j.schedule;
  j.schedule = { worker: wid, date, time, mins, assignedAt: was && was.worker === wid ? was.assignedAt : now, changedAt: now };
  if (!was || was.worker !== wid) { j.ack = null; j.brief = makeBrief(j, state.services); } else j.brief = makeBrief(j, state.services, j.brief);
  j.declined = null;
  move(j, 'schedule', `Assigned to ${w.name} for ${slotText(j)}.`, `Booked: ${w.name} will come ${slotText(j)}. Follow the job: ${trackLink(j)}`);
  return '';
}
const dayLabel = date => { const [y, m, d] = date.split('-').map(Number); return day(new Date(y, m - 1, d, 12).getTime()); };
const jobMins = j => (j.schedule && j.schedule.mins) || (j.service && service(j.service) ? service(j.service).mins : 60);
/** One-click choices for a job: who is free and when, people with the right skill first. */
function slotChips(j, onPick) {
  const list = suggest(state, j, Date.now());
  return list.length ? el('div', { className: 'quick' }, list.map(s => { const w = worker(s.worker); const b = el('button', { type: 'button', title: s.skilled ? `${w.name} does this kind of work` : `${w.name} is free but this is not their usual work`, textContent: `${first(w.name)} · ${dayLabel(s.date)} ${s.time}${s.skilled ? '' : ' (other trade)'}` }); b.addEventListener('click', () => onPick(s)); return b; })) : el('p', { className: 'muted small', textContent: 'Nobody is free in the next three days.' });
}
function scheduleView() {
  const now = Date.now(), today = isoDate(now), date = ui.calDate || today, plan = dayPlan(state, date, now), PX = 0.95;
  const shift = n => { const [y, m, d] = date.split('-').map(Number); ui.calDate = isoDate(new Date(y, m - 1, d + n, 12).getTime()); render(); };
  const all = plan.flatMap(p => p.blocks), from = Math.min(DAY.open * 60, ...all.map(b => Math.floor(b.start / 60) * 60)), to = Math.max(DAY.close * 60, ...all.map(b => Math.ceil(b.end / 60) * 60));
  const waiting = state.jobs.filter(j => ['confirmed', 'revisit'].includes(j.status)).sort((a, b) => a.createdAt - b.createdAt);
  if (ui.pick && !waiting.some(j => j.id === ui.pick)) ui.pick = '';
  const picked = jobById(ui.pick);
  const pickDate = input(date, { type: 'date', ariaLabel: 'Day shown' }); pickDate.addEventListener('change', () => { if (pickDate.value) { ui.calDate = pickDate.value; render(); } });
  const hours = []; for (let m = from; m < to; m += 60) hours.push(m);
  const hhmmOf = m => `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`;
  const col = p => { const w = worker(p.id), fit = picked ? skilled(w, picked.service) : true;
    const body = el('div', { className: `cal__col ${picked ? 'is-armed' : ''} ${picked && !fit ? 'is-other' : ''}`, style: `height:${(to - from) * PX}px;background-size:100% ${60 * PX}px` });
    if (picked && !p.off) for (const t of freeSlots(state, p.id, date, jobMins(picked), now, picked.id)) { const [h, mi] = t.split(':').map(Number), s = el('button', { type: 'button', className: 'cal__free', title: `Book ${picked.id} with ${w.name} at ${t}`, ariaLabel: `Book ${picked.id} with ${w.name} at ${t}`, style: `top:${(h * 60 + mi - from) * PX}px;height:${DAY.step * PX}px` }, el('span', { textContent: t })); s.addEventListener('click', () => { const err = bookJob(picked, p.id, date, t, jobMins(picked)); if (err) return toast(err); ui.pick = ''; commit(); toast(`${picked.id} booked with ${w.name}, ${dayLabel(date)} at ${t}.`); }); body.append(s); }
    for (const b of p.blocks) { const j = jobById(b.job), blk = el('button', { type: 'button', className: `cal__job pill--${b.status}`, style: `top:${(b.start - from) * PX}px;height:${Math.max(26, (b.end - b.start) * PX - 2)}px`, title: `${j.id} · ${j.title} · ${customer(j.customer).name}` }, el('strong', { textContent: `${hhmmOf(b.start)} ${j.title}` }), el('span', { textContent: `${customer(j.customer).name} · ${stageName(b.status)}${b.status === 'scheduled' && !j.ack ? ' · not accepted' : ''}` })); blk.addEventListener('click', () => openJob(j)); body.append(blk); }
    if (date === today) { const m = new Date(now).getHours() * 60 + new Date(now).getMinutes(); if (m >= from && m <= to) body.append(el('div', { className: 'cal__now', style: `top:${(m - from) * PX}px` })); }
    if (p.off) body.append(el('div', { className: 'cal__off', textContent: 'Not available today' }));
    return el('div', { className: 'cal__lane' }, el('div', { className: 'cal__head' }, face(w.name, 'avatar--sm'), el('div', {}, el('strong', { textContent: w.name }), el('span', { className: 'muted small', textContent: `${w.skill} · ${p.busy ? `${Math.round(p.busy / 6) / 10} h booked` : 'free all day'}` }))), body); };
  const gutter = el('div', { className: 'cal__lane cal__lane--time' }, el('div', { className: 'cal__head' }), el('div', { className: 'cal__col cal__col--time', style: `height:${(to - from) * PX}px` }, hours.map(m => el('span', { style: `top:${(m - from) * PX}px`, textContent: hhmmOf(m) }))));
  const side = el('div', { className: 'card cal__side' }, el('h3', { textContent: `Waiting to be booked (${waiting.length})` }),
    waiting.length ? [el('p', { className: 'muted small', textContent: picked ? `Free starts for ${picked.id} are marked on the calendar. Click one to book, or use a suggestion below.` : 'Click a job. The calendar then shows every free start for it.' }),
      el('div', { style: 'display:grid;gap:8px' }, waiting.map(j => { const c = customer(j.customer), on = j.id === ui.pick; const b = el('button', { className: `jcard ${on ? 'is-on' : ''}` }, el('strong', { textContent: `${j.id} · ${j.title}` }), el('span', { textContent: `${c.name} · ${jobMins(j)} min` }), el('span', { className: 'muted small', textContent: j.status === 'revisit' ? `Must come again: ${j.revisitReason}` : j.declined ? `${worker(j.declined.by).name} could not take it` : `Confirmed ${stamp(j.quote ? j.quote.acceptedAt || j.createdAt : j.createdAt)}` })); b.setAttribute('aria-pressed', on); b.addEventListener('click', () => { ui.pick = on ? '' : j.id; render(); });
        return on ? el('div', { style: 'display:grid;gap:6px' }, b, slotChips(j, s => { const err = bookJob(j, s.worker, s.date, s.time, jobMins(j)); if (err) return toast(err); ui.pick = ''; ui.calDate = s.date; commit(); toast(`${j.id} booked with ${worker(s.worker).name}, ${dayLabel(s.date)} at ${s.time}.`); })) : b; }))]
      : el('p', { className: 'note note--ok', textContent: 'Every confirmed job has a service person and a time.' }),
    el('p', { className: 'muted small', textContent: `Working day ${DAY.open}:00 to ${DAY.close}:00. ${DAY.travel} minutes are kept free between jobs for travel. A job on the calendar opens when you click it.` }));
  return [el('div', { className: 'row cal__bar' }, button('‹', () => shift(-1), 'btn--small'), button('Today', () => { ui.calDate = today; render(); }, 'btn--small'), button('›', () => shift(1), 'btn--small'), el('strong', { textContent: dayLabel(date) }), pickDate),
    el('div', { className: 'cal__wrap' }, el('div', { className: 'sheet cal__scroll' }, el('div', { className: 'cal', style: `grid-template-columns:52px repeat(${plan.length}, minmax(150px, 1fr))` }, gutter, plan.map(col))), side)];
}

// ---------- agent: payments ----------
/** Send the customer the payment link, or the next reminder. Every message is recorded on the job. */
function sendPayLink(j, by = me()) {
  const c = customer(j.customer), owes = due(j), n = j.payment.reminders.length, days = Math.floor((Date.now() - j.doneAt) / 86400e3), link = trackLink(j);
  const text = n === 0 ? `Hi ${first(c.name)}, the work for ${j.title} (job ${j.id}) is finished. The total is ${money(owes)}. You can pay online here: ${link}\nThank you for choosing ${state.company}.`
    : n === 1 ? `Hi ${first(c.name)}, a reminder that ${money(owes)} for job ${j.id} (${j.title}) is still open. You can pay here: ${link}\nIf you have paid already, please ignore this message.`
    : n === 2 ? `Hi ${first(c.name)}, ${money(owes)} for job ${j.id} is now ${days} days overdue. Please pay today: ${link}\nIf something is wrong with the work, reply here and we will sort it out.`
    : `Hi ${first(c.name)}, this is our final reminder. ${money(owes)} for job ${j.id}, finished ${day(j.doneAt)}, is ${days} days overdue. Please pay now: ${link}\nOur office will call you if this stays open.`;
  say(c.id, 'agent', text);
  j.payment.reminders.push({ at: Date.now(), by, level: n });
  log(j, n === 0 ? `Payment link sent to the customer: ${money(owes)}.` : `Payment reminder ${n} sent: ${money(owes)}, ${days} day${days === 1 ? '' : 's'} after the work.`, 'payment', by);
}
const remindLabel = n => (n === 0 ? 'Send payment link' : n >= REMIND_DAYS.length ? 'Send another reminder' : n === REMIND_DAYS.length - 1 ? 'Send final reminder' : `Send reminder ${n}`);
function recordPayment(j) {
  const m = select(PAY.map(x => [x, x]), 'Bank transfer'), a = input(due(j), { type: 'number', min: 0 });
  ask(`Record payment for ${j.id}`, [['Paid by', m], ['Amount', a]], 'Save', () => { if (!(Number(a.value) > 0)) return 'Type the amount received.'; pay(j, m.value, Number(a.value), Date.now()); log(j, `Payment recorded: ${money(Number(a.value))} by ${m.value.toLowerCase()}.`, 'payment'); if (due(j) <= 0) say(j.customer, 'system', `Payment received: ${money(Number(a.value))}. Thank you.`); });
}
function sendToAccounts(j) { const c = customer(j.customer); j.accounts = { at: Date.now(), by: me() }; log(j, `Sent to accounts for billing under contract ${c.contract ? c.contract.no : ''}. Visit value ${money(contractValue(j))}.`, 'payment'); }
function paymentsView() {
  const now = Date.now(), r = receivables(state, now);
  const tile = (n, l, tone = '') => el('div', { className: `tile ${tone}` }, el('b', { textContent: n }), el('span', { className: 'muted small', textContent: l }));
  const rowOpen = x => { const j = jobById(x.job), n = x.sent;
    const status = x.held ? 'Cash collected, not handed in' : n === 0 ? 'Link not sent yet' : `${n === 1 ? 'Link sent' : `Link and ${n - 1} reminder${n === 2 ? '' : 's'} sent`}, last ${stamp(x.lastAt)}`;
    const seen = x.seenAt ? `Customer opened the link ${stamp(x.seenAt)}` : n ? 'Link not opened yet' : '';
    return el('tr', {}, el('td', {}, el('strong', { textContent: x.customer }), el('div', { className: 'muted small', textContent: `${j.id} · ${j.title}` })), el('td', { className: 'num', textContent: money(x.owes) }),
      el('td', {}, x.days === 0 ? 'Today' : `${x.days} day${x.days === 1 ? '' : 's'} ago`, x.days >= 3 ? el('span', { className: 'pill pill--late', style: 'margin-left:6px', textContent: 'Overdue' }) : null),
      el('td', { textContent: x.choice === 'cash' ? 'Cash to service person' : x.choice === 'online' ? 'Online' : 'Not chosen' }), el('td', {}, status, seen ? el('div', { className: `small ${x.seenAt ? '' : 'muted'}`, textContent: seen }) : null),
      el('td', {}, el('div', { className: 'row' }, x.held ? null : button(remindLabel(n), () => { sendPayLink(j); commit(); toast(`Message sent to ${x.customer} on WhatsApp.`); }, x.next && x.next.isDue ? 'btn--primary btn--small' : 'btn--small'), button('Record payment', () => recordPayment(j), 'btn--small'), button('Open job', () => openJob(j), 'btn--quiet btn--small')))); };
  const rowContract = x => { const j = jobById(x.job), c = customer(j.customer); return el('tr', {}, el('td', {}, el('strong', { textContent: x.customer }), el('div', { className: 'muted small', textContent: `${j.id} · ${j.title}` })), el('td', { textContent: c.contract ? c.contract.no : 'No contract on file' }), el('td', { textContent: day(x.doneAt) }), el('td', { className: 'num', textContent: money(x.value) }),
    el('td', {}, x.sentAt ? el('span', { className: 'pill pill--done', textContent: `Sent to accounts ${day(x.sentAt)}` }) : el('span', { className: 'pill pill--new', textContent: 'Not sent yet' })), el('td', {}, el('div', { className: 'row' }, x.sentAt ? null : button('Send to accounts', () => { sendToAccounts(j); commit(); }, 'btn--primary btn--small'), button('Open job', () => openJob(j), 'btn--quiet btn--small')))); };
  const csv = () => { const esc = v => `"${String(v).replace(/"/g, '""')}"`, rows = [['Job', 'Customer', 'Contract', 'Service', 'Finished', `Visit value (${state.currency})`, 'Sent to accounts'], ...r.contract.map(x => { const j = jobById(x.job), c = customer(j.customer); return [j.id, x.customer, c.contract ? c.contract.no : '', j.title, isoDate(x.doneAt), x.value, x.sentAt ? isoDate(x.sentAt) : '']; })];
    const a = el('a', { href: URL.createObjectURL(new Blob([rows.map(row => row.map(esc).join(',')).join('\r\n')], { type: 'text/csv' })), download: `contract-visits-${isoDate(now)}.csv` }); document.body.append(a); a.click(); a.remove(); };
  const max = Math.max(1, ...r.ageing.map(x => x[1]));
  return [el('div', { className: 'tiles' }, tile(money(r.outstanding), `Waiting for payment (${r.open.length} job${r.open.length === 1 ? '' : 's'})`, r.outstanding ? 'is-warn' : ''), tile(money(r.overdue), 'Overdue, 3 days or more', r.overdue ? 'is-late' : ''), tile(r.toSend, 'Messages to send today', r.toSend ? 'is-warn' : ''), tile(money(r.collectedWeek), 'Received in 7 days'), tile(r.forAccounts, 'Contract visits to send to accounts', r.forAccounts ? 'is-warn' : '')),
    el('div', { className: 'card' }, el('h3', { textContent: 'One-off jobs: money you have to chase' }), el('p', { className: 'muted small', style: 'margin-bottom:8px', textContent: `The payment link goes out when the work is done. Reminders are due ${REMIND_DAYS.slice(1).join(', ')} days later. A button turns red when a message is due.` }),
      r.open.length ? el('div', { className: 'tablewrap' }, el('table', { className: 'data pay' }, el('thead', {}, el('tr', {}, ['Customer and job', 'Owes', 'Work finished', 'Pays by', 'Follow-up so far', 'Next step'].map(t => el('th', { textContent: t })))), el('tbody', {}, r.open.map(rowOpen)))) : el('p', { className: 'note note--ok', textContent: 'Nothing is waiting for payment.' })),
    el('div', { className: 'cols2' }, el('div', { className: 'card' }, el('h3', { textContent: 'How old is the unpaid money' }), el('div', { className: 'bars' }, r.ageing.map(([name, v]) => { const i = el('i'); i.style.width = `${(v / max) * 100}%`; return el('div', { className: 'bars__row' }, el('span', { textContent: name }), el('strong', { textContent: money(v) }), el('div', { className: 'bars__bar' }, i)); }))),
      el('div', { className: 'card' }, el('h3', { textContent: 'How the two kinds of customer are handled' }), el('p', { className: 'small', textContent: 'One-off customer: the agent quotes, the customer pays online or in cash, and the agent follows up here until it is paid.' }), el('p', { className: 'small', style: 'margin-top:6px', textContent: 'Annual contract customer: the visit is covered, the customer is not asked to pay, and the finished visit is passed to accounts. Extra work outside the contract is charged like a one-off job.' }))),
    el('div', { className: 'card' }, el('div', { className: 'row', style: 'justify-content:space-between;margin-bottom:8px' }, el('h3', { style: 'margin:0', textContent: 'Annual contract visits: for the accounts department' }), button('Download for accounts (CSV)', csv, 'btn--small')),
      r.contract.length ? el('div', { className: 'tablewrap' }, el('table', { className: 'data pay' }, el('thead', {}, el('tr', {}, ['Customer and job', 'Contract', 'Finished', 'Visit value', 'Status', ''].map(t => el('th', { textContent: t })))), el('tbody', {}, r.contract.map(rowContract)))) : el('p', { className: 'muted small', textContent: 'No contract visits finished yet.' }))];
}

// ---------- agent: board, customers, prices ----------
function board() {
  const cols = [['New', ['new']], ['Quote sent', ['quoted']], ['Confirmed, not assigned', ['confirmed']], ['Scheduled', ['scheduled']], ['In the field', ['enroute', 'onsite', 'working']], ['Must come again', ['revisit']], ['Work done', ['done']], ['Closed', ['closed']]];
  return el('div', { className: 'board' }, cols.map(([name, stages]) => { const list = state.jobs.filter(j => stages.includes(j.status)).sort((a, b) => (slotStart(a) || a.createdAt) - (slotStart(b) || b.createdAt));
    return el('section', { className: 'col' }, el('div', { className: 'col__h' }, el('span', { textContent: name }), el('span', { textContent: list.length })), list.slice(0, 12).map(j => { const c = customer(j.customer); const b = el('button', { className: 'jcard' }, el('strong', { textContent: `${j.id} · ${j.title}` }), el('span', { textContent: c.name }), el('span', { className: 'muted small', textContent: j.schedule ? `${worker(j.schedule.worker).name} · ${slotText(j)}` : `Opened ${day(j.createdAt)}` }), stages.length > 1 ? pill(j) : null); b.addEventListener('click', () => { ui.chat = c.id; ui.tab = 'inbox'; ui.pane = 'chat'; render(); }); return b; })); }));
}
function customersTable() {
  return el('div', { className: 'card tablewrap' }, el('table', { className: 'data' }, el('thead', {}, el('tr', {}, ['ID', 'Name', 'Phone', 'Address', 'Type', 'Jobs', 'Latest job'].map(t => el('th', { textContent: t })))),
    el('tbody', {}, state.customers.map(c => { const js = jobsOf(c.id), tr = el('tr', { className: 'click', tabIndex: 0 }, el('td', { textContent: c.id }), el('td', { textContent: c.name }), el('td', { textContent: c.phone }), el('td', { textContent: c.address || 'Not given' }), el('td', {}, c.contract ? el('span', { className: 'pill pill--scheduled', textContent: `Contract ${c.contract.no}` }) : 'One-off'), el('td', { textContent: js.length }), el('td', {}, js[0] ? [`${js[0].id} · ${js[0].title} `, pill(js[0])] : 'None'));
      const open = () => { ui.chat = c.id; ui.tab = 'inbox'; ui.pane = 'chat'; render(); }; tr.addEventListener('click', open); tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); }); return tr; }))));
}
function prices() {
  const row = s => el('tr', {}, el('td', {}, Object.assign(input(s.name, { ariaLabel: 'Service name' }), { onchange(e) { s.name = e.target.value.trim() || s.name; commit(); } })), el('td', {}, Object.assign(input(s.price, { type: 'number', min: 0, ariaLabel: 'Price' }), { onchange(e) { s.price = Math.max(0, Number(e.target.value) || 0); commit(); } })), el('td', {}, Object.assign(input(s.mins, { type: 'number', min: 15, step: 15, ariaLabel: 'Minutes' }), { onchange(e) { s.mins = Math.max(15, Number(e.target.value) || 60); commit(); } })),
    el('td', {}, Object.assign(input((s.keywords || []).join(', '), { ariaLabel: 'Words that point to this service' }), { onchange(e) { s.keywords = e.target.value.toLowerCase().split(',').map(x => x.trim()).filter(Boolean); commit(); } })),
    el('td', {}, Object.assign(input((s.tools || []).join(', '), { ariaLabel: 'Tools to bring' }), { onchange(e) { s.tools = e.target.value.split(',').map(x => x.trim()).filter(Boolean); commit(); } })),
    el('td', {}, Object.assign(input((s.parts || []).join(', '), { ariaLabel: 'Parts that may be needed' }), { onchange(e) { s.parts = e.target.value.split(',').map(x => x.trim()).filter(Boolean); commit(); } })));
  return el('div', { className: 'card tablewrap' }, el('p', { className: 'muted small', style: 'margin-bottom:8px', textContent: 'Prices fill in the quote. The words column is how a new WhatsApp message is matched to a service. Tools and parts become the checklist on the service person\'s phone.' }), el('table', { className: 'data' }, el('thead', {}, el('tr', {}, ['Service', `Price (${state.currency})`, 'Minutes', 'Words that point to it', 'Tools to bring', 'Parts that may be needed'].map(t => el('th', { textContent: t })))), el('tbody', {}, state.services.map(row))),
    el('div', { className: 'row', style: 'margin-top:10px' }, button('Add a service', () => { state.services.push({ id: `s${Date.now()}`, name: 'New service', price: 100, mins: 60, keywords: [], tools: [], parts: [] }); commit(); })));
}
const TABS = [['inbox', 'Inbox'], ['list', 'Jobs list'], ['board', 'Jobs board'], ['schedule', 'Schedule'], ['payments', 'Payments'], ['team', 'Team'], ['customers', 'Customers'], ['prices', 'Price list']];
const openJob = j => { ui.chat = j.customer; ui.tab = 'inbox'; ui.pane = 'job'; render(); window.scrollTo(0, 0); };
const personLink = w => `${location.origin}${location.pathname}#me=${w.id}-${w.key}`;
const face = (name, cls = '') => el('span', { className: `avatar ${cls}`, textContent: String(name || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase(), title: name });
/** Every job as rows, grouped the way the agent works through them. */
function jobsList() {
  const groups = [['Needs you now', ['new', 'confirmed', 'revisit', 'done']], ['Waiting for the customer', ['quoted']], ['Booked and in the field', ['scheduled', 'enroute', 'onsite', 'working']], ['Closed', ['closed', 'cancelled']]];
  const row = j => { const c = customer(j.customer), w = j.schedule ? worker(j.schedule.worker) : null, owes = j.quote ? due(j) : 0;
    const tr = el('tr', { className: 'click', tabIndex: 0 }, el('td', {}, el('span', { className: `check ${['done', 'closed'].includes(j.status) ? 'is-done' : ''}`, ariaHidden: 'true' }), el('strong', { textContent: j.title }), el('span', { className: 'muted small', textContent: ` ${j.id}` })), el('td', { textContent: c.name }), el('td', {}, w ? [face(w.name, 'avatar--sm'), ` ${w.name}`] : el('span', { className: 'muted', textContent: 'Nobody yet' })), el('td', { textContent: j.schedule ? slotText(j) : `Opened ${day(j.createdAt)}` }), el('td', {}, pill(j)), el('td', { className: 'num', textContent: !j.quote ? '' : owes > 0 ? money(owes) : 'Paid' }));
    tr.addEventListener('click', () => openJob(j)); tr.addEventListener('keydown', e => { if (e.key === 'Enter') openJob(j); }); return tr; };
  return el('div', { className: 'sheet tablewrap' }, el('table', { className: 'data list' }, el('thead', {}, el('tr', {}, ['Job', 'Customer', 'Service person', 'When', 'Stage', 'To pay'].map(t => el('th', { textContent: t })))),
    groups.map(([name, stages]) => { const list = state.jobs.filter(j => stages.includes(j.status)).sort((a, b) => (slotStart(b) || b.createdAt) - (slotStart(a) || a.createdAt)); return list.length ? el('tbody', {}, el('tr', { className: 'group' }, el('td', { colSpan: 6, textContent: `${name} (${list.length})` })), list.map(row)) : null; })));
}
/** The service people: what each has on, whether they accepted, and their private phone link. */
function teamView() {
  const now = Date.now();
  return el('div', { className: 'team' }, state.workers.map(w => { const mine = state.jobs.filter(j => j.schedule && j.schedule.worker === w.id && ['scheduled', 'enroute', 'onsite', 'working'].includes(j.status)).sort((a, b) => slotStart(a) - slotStart(b)), wait = workerNotices(state, w.id, now).length, link = personLink(w);
    return el('section', { className: 'card' }, el('div', { className: 'person' }, face(w.name), el('div', { style: 'flex:1' }, el('strong', { textContent: w.name }), el('div', { className: 'muted small', textContent: `${w.skill} · ${mine.length} open job${mine.length === 1 ? '' : 's'}${wait ? ` · ${wait} notification${wait === 1 ? '' : 's'} not opened` : ''}` })), el('span', { className: `pill ${w.off ? 'pill--late' : 'pill--done'}`, textContent: w.off ? 'Not available today' : 'Available' })),
      mine.length ? el('div', { className: 'rows' }, mine.map(j => { const unread = j.thread.filter(m => m.from === 'worker' && !m.seenAt).length; const b = el('button', { className: 'rowbtn' }, el('span', {}, el('strong', { textContent: j.title }), el('span', { className: 'muted small', textContent: ` ${customer(j.customer).name} · ${slotText(j)}` })), el('span', { className: 'row' }, unread ? el('span', { className: 'pill pill--late', textContent: `${unread} new message${unread === 1 ? '' : 's'}` }) : null, j.status === 'scheduled' && !j.ack ? el('span', { className: 'pill pill--new', textContent: 'Not accepted' }) : pill(j))); b.addEventListener('click', () => openJob(j)); return b; })) : el('p', { className: 'muted small', textContent: 'No open jobs.' }),
      el('div', { className: 'row' }, button('Copy phone link', async () => { try { await navigator.clipboard.writeText(link); toast(`Link for ${w.name} copied. It opens only ${w.name}'s jobs.`); } catch (e) { toast(link); } }, 'btn--small'), el('a', { className: 'small', href: link, target: '_blank', rel: 'noopener', textContent: `Open ${first(w.name)}'s sign-in page` }))); }),
    el('p', { className: 'muted small', style: 'grid-column:1/-1', textContent: 'Each service person has their own link and PIN. After signing in they see their jobs only, with no menu, no other people and no customer phone numbers. To message someone, open one of their jobs.' }));
}
function agentView() {
  return [ui.tab === 'schedule' ? scheduleView() : ui.tab === 'payments' ? paymentsView() : ui.tab === 'list' ? jobsList() : ui.tab === 'board' ? board() : ui.tab === 'team' ? teamView() : ui.tab === 'customers' ? customersTable() : ui.tab === 'prices' ? prices() : inbox()];
}
const alertList = list => el('ul', { className: 'alerts', style: 'padding:12px' }, list.length ? list.map(x => { const b = el('button', { className: `note note--${x.tone === 'late' ? 'late' : x.tone === 'warn' ? 'warn' : 'info'}`, textContent: x.text }); b.addEventListener('click', () => { const j = jobById(x.job); if (dlg.open) dlg.close(); view.role = 'agent'; ui.tab = 'inbox'; ui.pane = 'job'; ui.chat = j.customer; commit(); }); return el('li', {}, b); }) : el('li', { className: 'muted', textContent: 'Nothing needs attention.' }));

// ---------- service person (phone) ----------
// Everything shown here is read from forWorker(), which carries no prices, quote or payments.
// The job itself is only touched to record what the service person does.
function openWorkerJob(j) {
  const now = Date.now(), w = worker(j.schedule.worker);
  for (const m of j.thread) if (m.from === 'agent' && !m.seenAt) m.seenAt = now;
  for (const e of j.extra) if (['approved', 'declined'].includes(e.status)) e.toldWorker = true;
  if (j.ack && j.schedule.changedAt > j.ack.at) { j.ack.at = now; log(j, `${w.name} saw the new booking: ${slotText(j)}.`, 'ack', w.name); }
  view.job = j.id; commit();
}
function workerView() {
  const w = worker(view.worker), now = Date.now();
  const mine = state.jobs.filter(j => j.schedule && j.schedule.worker === w.id);
  const j = mine.find(x => x.id === view.job);
  if (j) return el('div', { className: 'phone' }, button('← My jobs', () => { view.job = ''; commit(); }, 'btn--quiet'), workerJob(j, w));
  const notices = workerNotices(state, w.id, now), tone = { new: 'info', late: 'late', soon: 'warn', changed: 'warn', message: 'info', extra: 'ok', cash: 'warn' };
  const active = mine.filter(x => ['scheduled', 'enroute', 'onsite', 'working'].includes(x.status)).sort((a, b) => slotStart(a) - slotStart(b));
  const recent = mine.filter(x => ['done', 'closed', 'revisit'].includes(x.status)).sort((a, b) => (b.doneAt || slotStart(b)) - (a.doneAt || slotStart(a))).slice(0, 5);
  const item = x => { const v = forWorker(x, state), late = v.status === 'scheduled' && slotStart(x) < now; const b = el('button', { className: 'jcard' }, el('span', { className: 'row', style: 'justify-content:space-between' }, el('strong', { textContent: slotText(x) }), v.status === 'scheduled' && !v.ack ? el('span', { className: 'pill pill--new', textContent: 'New, not accepted' }) : late ? el('span', { className: 'pill pill--late', textContent: 'Late' }) : pill(x)), el('span', { textContent: `${v.title} · ${v.customer.name}` }), el('span', { className: 'muted small', textContent: v.customer.address || 'Address not given' })); b.addEventListener('click', () => openWorkerJob(x)); return b; };
  return el('div', { className: 'phone' }, el('div', { className: 'hello' }, el('h2', { textContent: `Hello ${first(w.name)}` }), el('p', { className: 'muted', textContent: `${day(now)} · ${active.length} job${active.length === 1 ? '' : 's'} to do · ${w.skill}` }),
      el('div', { className: 'row', style: 'margin-top:8px' }, el('span', { className: `pill ${w.off ? 'pill--late' : 'pill--done'}`, textContent: w.off ? 'Not available today' : 'Available today' }), button(w.off ? 'I am available again' : 'I am not available today', () => { w.off = !w.off; access(w.name, w.off ? 'Marked not available today.' : 'Marked available.'); commit(); toast(w.off ? 'The office can see you are not available.' : 'The office can see you are available.'); }, 'btn--small'))),
    el('div', { className: 'card' }, el('h3', { textContent: `Notifications (${notices.length})` }), notices.length ? el('div', { className: 'notices' }, notices.map(n => { const b = el('button', { className: `note note--${tone[n.kind]}` }, el('strong', { textContent: n.text }), el('small', { textContent: n.sub })); b.addEventListener('click', () => openWorkerJob(jobById(n.job))); return b; })) : el('p', { className: 'muted', textContent: 'Nothing new. You are up to date.' }),
      el('p', { className: 'muted small', style: 'margin-top:8px', textContent: 'In this demo a notification appears here. On a live system the same text also goes to the phone as a WhatsApp message.' })),
    el('div', { className: 'card' }, el('h3', { textContent: `My jobs (${active.length})` }), active.length ? el('div', { style: 'display:grid;gap:8px' }, active.map(item)) : el('p', { className: 'muted', textContent: 'Nothing booked. New jobs appear here when the office assigns them.' })),
    recent.length ? el('div', { className: 'card' }, el('h3', { textContent: 'Recent' }), el('div', { style: 'display:grid;gap:8px' }, recent.map(item))) : null);
}
function workerJob(j, w) {
  const v = forWorker(j, state), c = v.customer, role = 'worker', accepted = Boolean(v.ack), step = nextStep(j);
  const act = [];
  if (v.status === 'scheduled' && !accepted) {
    act.push(button('Accept this job', () => { j.ack = { at: Date.now(), by: w.id }; log(j, `${w.name} accepted the job.`, 'ack'); commit(); toast('Accepted. The office can see that.'); }, 'btn--primary btn--big'));
    act.push(button('I cannot do this job', () => { const r = select(DECLINE.map(x => [x, x]), DECLINE[0]), n = input('', { placeholder: 'Anything the office should know? (optional)' }); ask('I cannot do this job', [['Reason', r], ['Note', n]], 'Send back to the office', () => { j.declined = { by: w.id, reason: r.value, at: Date.now() }; j.schedule = null; j.ack = null; j.brief = null; move(j, 'decline', `${w.name} cannot take the job: ${r.value}. ${n.value.trim()}`.trim()); view.job = ''; }); }, 'btn--big'));
  }
  if (accepted && can(j, 'depart', role)) act.push(button('I am on my way', () => { const open = v.brief ? v.brief.tools.filter(t => !t.state) : [], lacking = v.brief ? v.brief.tools.filter(t => t.state === 'missing').map(t => t.name) : []; if (open.length) return toast('First mark each tool: "Have it" or "Don\'t have".');
    move(j, 'depart', `${w.name} is on the way.${lacking.length ? ` Left without: ${lacking.join(', ')}.` : ' All tools packed.'}`, `${w.name} is on the way to you.`); commit(); }, 'btn--primary btn--big'));
  if (can(j, 'arrive', role)) act.push(button('I have arrived', () => { move(j, 'arrive', `${w.name} arrived at the address.`, `${w.name} has arrived.`); j.visits.push({ date: isoDate(Date.now()), time: hhmm(Date.now()), worker: w.id, outcome: '', reason: '' }); commit(); }, 'btn--primary btn--big'));
  if (can(j, 'start', role)) act.push(button('Start work', () => { move(j, 'start', `${w.name} started work.`); commit(); }, 'btn--primary btn--big'));
  if (can(j, 'finish', role)) {
    act.push(button('Work is done', () => { const name = input(c.name, { placeholder: 'Customer name' }), note = el('textarea', { placeholder: 'What was done?' }); const warn = v.photos.some(p => p.kind === 'after') ? null : el('p', { className: 'note note--warn', textContent: 'No "after" photo yet. Add one first if you can.' });
      ask('Finish the job', [[null, warn], ['What was done', note], ['Customer who checked the work', name]], 'Mark as done', () => { if (!name.value.trim()) return 'Type the name of the customer who checked the work.'; if (v.extra.some(e => ['pricing', 'pending'].includes(e.status))) return 'Extra work is still waiting for an answer. Ask the office.';
        j.signoff = { name: name.value.trim(), at: Date.now() }; j.doneAt = Date.now(); if (j.visits.length) j.visits[j.visits.length - 1].outcome = 'done'; move(j, 'finish', `Work done. ${note.value.trim()} Checked by ${name.value.trim()}.`.replace('  ', ' '), `The work is finished. Please rate the job: ${trackLink(j)}`); if (due(j) > 0 && j.payment.choice !== 'cash') sendPayLink(j, 'System'); if (!cashToCollect(j)) view.job = ''; }); }, 'btn--primary btn--big'));
    act.push(button('Need more time', () => { const m = select([['30', '30 minutes'], ['60', '1 hour'], ['120', '2 hours']], '30'), r = input('', { placeholder: 'Why?' }); ask('Need more time', [['How much longer', m], ['Reason', r]], 'Tell the office', () => { j.schedule.mins += Number(m.value); log(j, `Needs ${m.value} more minutes. ${r.value.trim()}`.trim(), 'delay'); say(j.customer, 'system', `${w.name} needs about ${m.value} more minutes to finish.`); }); }, 'btn--big'));
    act.push(button('I found extra work', () => { const d = el('textarea', { placeholder: 'What did you find, and what is needed to fix it?' }); ask('Extra work found', [['Describe it', d], [null, el('p', { className: 'muted small', textContent: 'The office sets the price and asks the customer. Do not quote a price yourself, and do not start until you see "approved" here.' })]], 'Send to the office', () => { if (d.value.trim().length < 5) return 'Describe what you found.';
      j.extra.push({ id: `e${Date.now()}`, desc: d.value.trim(), price: 0, status: 'pricing', at: Date.now() }); log(j, `Extra work found: ${d.value.trim()}. Sent to the office for a price.`, 'extra'); }); }, 'btn--big'));
  }
  if (can(j, 'comeAgain', role)) act.push(button('Must come again', () => { const r = select(REASONS.map(x => [x, x]), REASONS[0]), n = input('', { placeholder: 'Details for the office' }); ask('Must come again', [['Reason', r], ['Details', n]], 'Send back to the office', () => { j.revisitReason = r.value; if (j.visits.length) Object.assign(j.visits[j.visits.length - 1], { outcome: 'revisit', reason: r.value });
    move(j, 'comeAgain', `Must come again: ${r.value}. ${n.value.trim()}`.trim(), `${w.name} needs to come back to finish the job (${r.value.toLowerCase()}). We will message you with a new time.`); view.job = ''; }); }, 'btn--big btn--danger'));
  const part = () => { const n = input('', { placeholder: 'Part name and size' }), q = input(1, { type: 'number', min: 1 }); ask('Part used', [['Part', n], ['How many', q]], 'Add', () => { if (!n.value.trim()) return 'Type the part name.'; const qty = Math.max(1, Number(q.value) || 1); j.parts.push({ name: n.value.trim(), qty, cost: 0 }); log(j, `Part used: ${n.value.trim()} x ${qty}.`, 'part'); }); };
  const live = ['enroute', 'onsite', 'working'].includes(v.status), canTick = accepted && ['scheduled', 'enroute'].includes(v.status);
  const setTool = (i, st) => { const t = j.brief.tools[i]; t.state = t.state === st ? '' : st; if (t.state === 'missing') log(j, `${w.name} does not have: ${t.name}.`, 'tools'); commit(); };
  const text = input('', { placeholder: `Message to ${first(v.agent)}`, ariaLabel: 'Message to the office' });
  const send = () => { const m = text.value.trim(); if (!m) return; j.thread.push({ from: 'worker', text: m, at: Date.now(), seenAt: 0 }); log(j, `Message to the office: ${m}`, 'message'); commit(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const collect = v.collect, canCollect = ['onsite', 'working', 'done'].includes(v.status);
  const moneyCard = !accepted || ['closed', 'revisit'].includes(v.status) && collect.mode !== 'cash' ? null
    : collect.mode === 'cash' ? el('div', { className: 'cash' }, el('span', { textContent: 'The customer is paying cash. Collect exactly:' }), el('b', { textContent: money(collect.cash) }), el('span', { textContent: 'Count it in front of the customer. Hand it in at the office the same day.' }),
      canCollect ? button('Cash collected', () => { const amt = collect.cash; ask('Cash collected', [[null, el('p', { textContent: `Confirm you have received ${money(amt)} in cash from ${c.name}.` })]], 'Yes, I have it', () => { pay(j, 'Cash', amt, Date.now(), w.id); log(j, `${w.name} collected ${money(amt)} in cash.`, 'payment'); say(j.customer, 'system', `Payment received: ${money(amt)} in cash. Thank you.`); if (j.status === 'done') view.job = ''; }); }, 'btn--primary btn--big') : el('span', { textContent: 'You can confirm the cash once you have arrived.' }))
    : el('p', { className: `note note--${collect.mode === 'paid' ? 'ok' : 'info'}`, textContent: collect.mode === 'none' ? 'Payment: this visit is covered by the customer\'s contract. Do not collect any money.' : collect.mode === 'paid' ? 'Payment: already paid. Do not collect any money.' : collect.mode === 'online' ? 'Payment: the customer pays online. Do not collect any money.' : 'Payment: the customer has not chosen how to pay. Do not collect any money. If they want to pay cash, message your agent.' });
  return [el('div', { className: 'card', style: 'display:grid;gap:10px' }, el('div', { className: 'job__head' }, el('div', {}, el('h2', { textContent: v.title }), el('div', { className: 'muted small', textContent: `${v.id} · ${slotText(j)} · ${v.schedule.mins} min` })), pill(j)),
    step ? el('p', { className: 'note note--info next', textContent: `Next: ${step}` }) : null,
    el('dl', { className: 'kv' }, el('dt', { textContent: 'Customer' }), el('dd', { textContent: c.name }), el('dt', { textContent: 'Address' }), el('dd', {}, c.address || 'Not given', c.address ? [' · ', el('a', { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}`, target: '_blank', rel: 'noopener', textContent: 'Open in Maps' })] : null),
      el('dt', { textContent: 'Problem' }), el('dd', { textContent: v.desc || 'No description' }), el('dt', { textContent: 'Your agent' }), el('dd', { textContent: `${v.agent}. Ask ${first(v.agent)} for anything else you need.` }), el('dt', { textContent: 'To do' }), el('dd', {}, v.todo.map(l => el('div', { textContent: `${l.name} x ${l.qty}` })), v.extra.filter(e => e.status === 'approved').map(e => el('div', { textContent: `Extra (approved): ${e.desc}` })))),
    v.extra.filter(e => e.status !== 'approved').map(e => el('p', { className: `note note--${e.status === 'declined' ? 'late' : 'warn'}`, textContent: e.status === 'declined' ? `Extra work declined by the customer, do not do it: ${e.desc}` : e.status === 'pricing' ? `Extra work sent to the office, waiting for a price: ${e.desc}. Do not start it.` : `Extra work is with the customer for approval: ${e.desc}. Do not start it.` })),
    v.revisitReason && v.status === 'scheduled' ? el('p', { className: 'note note--info', textContent: `Return visit. Last time: ${v.revisitReason}.` }) : null),
    el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: `Messages with ${first(v.agent)} (your agent)` }), v.thread.length ? el('div', { className: 'thread thread--mini' }, v.thread.map(m => el('div', { className: `msg ${m.from === 'worker' ? 'msg--agent' : ''}` }, m.text, el('time', { textContent: `${m.from === 'worker' ? 'You' : first(v.agent)} · ${stamp(m.at)}` })))) : el('p', { className: 'muted small', textContent: `No special instructions. Need the gate code, a contact on site or anything else? Ask ${first(v.agent)} here.` }),
      OPEN.has(v.status) ? el('div', { className: 'composer__row' }, text, button('Send', send, 'btn--primary')) : null),
    v.brief ? el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: 'Tools to bring' }), v.brief.tools.length ? el('ul', { className: 'tools' }, v.brief.tools.map((t, i) => el('li', {}, el('span', { textContent: t.name }),
        canTick ? [Object.assign(el('button', { type: 'button', className: `tick ${t.state === 'packed' ? 'is-yes' : ''}`, textContent: 'Have it' }), { onclick() { setTool(i, 'packed'); } }), Object.assign(el('button', { type: 'button', className: `tick ${t.state === 'missing' ? 'is-no' : ''}`, textContent: 'Don\'t have' }), { onclick() { setTool(i, 'missing'); } })]
          : el('span', { className: `tag tag--${t.state || 'none'}`, textContent: t.state === 'packed' ? 'Packed' : t.state === 'missing' ? 'Not with you' : 'Not checked' })))) : el('p', { className: 'muted small', textContent: 'No tools listed for this job.' }),
      v.brief.parts.length ? el('p', { className: 'small', textContent: `Parts you may need: ${v.brief.parts.join(', ')}.` }) : null,
      v.status === 'scheduled' && !accepted ? el('p', { className: 'muted small', textContent: 'Accept the job to tick the list.' }) : canTick ? el('p', { className: 'muted small', textContent: '"Don\'t have" tells the office straight away, so they can send the tool or move the job.' }) : null) : null,
    act.length ? el('div', { className: 'card', style: 'display:grid;gap:8px' }, act) : null,
    moneyCard,
    el('div', { className: 'card' }, el('h3', { textContent: 'Photos' }), photoStrip(j), live ? el('div', { className: 'row', style: 'margin-top:8px' }, button('Add "before" photo', () => addPhoto(j, 'before')), button('Add "after" photo', () => addPhoto(j, 'after'))) : null),
    live ? el('div', { className: 'card' }, el('h3', { textContent: 'Parts used' }), v.parts.length ? el('p', { className: 'small', textContent: v.parts.map(p => `${p.name} x ${p.qty}`).join(', ') }) : el('p', { className: 'muted small', textContent: 'No parts recorded.' }), el('div', { className: 'row', style: 'margin-top:8px' }, button('Add a part', part))) : null,
    el('div', { className: 'card' }, el('h3', { textContent: 'Record' }), timeline(v.record))];
}

// ---------- customer tracking page ----------
function customerView() {
  const jobs = [...state.jobs].sort((a, b) => b.createdAt - a.createdAt);
  let j = jobById(ui.track) || jobById(view.job) || jobs.find(x => ['quoted', 'working'].includes(x.status)) || jobs[0];
  const pick = select(jobs.map(x => [x.id, `${x.id} · ${customer(x.customer).name} · ${stageName(x.status)}`]), j.id, { ariaLabel: 'Job' });
  pick.addEventListener('change', () => { view.job = pick.value; commit(); });
  const c = customer(j.customer), role = 'customer', w = j.schedule ? worker(j.schedule.worker) : null, covered = j.billing === 'contract';
  if (ui.track && j.payment.reminders.length && !j.payment.linkSeenAt && due(j) > 0) { j.payment.linkSeenAt = Date.now(); log(j, 'Customer opened the payment link.', 'payment', c.name); save(state); remember(); }
  const order = ['new', 'quoted', 'confirmed', 'scheduled', 'enroute', 'working', 'done'], at = { onsite: 'working', revisit: 'scheduled', closed: 'done', cancelled: 'new' }[j.status] || j.status, idx = order.indexOf(at);
  const names = ['Request received', 'Quote sent', 'You confirmed', w ? `Booked: ${w.name}, ${slotText(j)}` : 'Visit booked', 'On the way', 'Work in progress', 'Work done'];
  const steps = el('div', { className: 'steps' }, names.map((n, i) => el('div', { className: `step ${i < idx || (i === idx && ['done', 'closed'].includes(j.status)) ? 'is-done' : i === idx ? 'is-now' : ''}`, textContent: n })));
  const blocks = [el('div', { className: 'card' }, el('p', { className: 'muted small', textContent: `${state.company} · job ${j.id}` }), el('h2', { style: 'font-size:20px;margin:2px 0 10px', textContent: `Hello ${first(c.name)}` }), j.status === 'cancelled' ? el('p', { className: 'note note--info', textContent: 'This job was cancelled.' }) : steps,
    j.status === 'revisit' ? el('p', { className: 'note note--warn', textContent: `We need to come back to finish (${j.revisitReason.toLowerCase()}). We will message you with a new time.` }) : null)];
  if (j.quote) blocks.push(el('div', { className: 'card' }, el('h3', { textContent: covered ? 'Your visit' : 'Your quote' }), el('table', { className: 'lines' }, el('tbody', {}, j.quote.lines.map(l => el('tr', {}, el('td', { textContent: `${l.name} x ${l.qty}` }), el('td', { className: 'num', textContent: covered ? 'Covered by contract' : money(l.qty * l.price) }))), (j.extra || []).filter(e => e.status === 'approved').map(e => el('tr', {}, el('td', { textContent: `Extra: ${e.desc}` }), el('td', { className: 'num', textContent: money(e.price) }))))),
    el('div', { className: 'total', style: 'margin-top:8px' }, el('span', { textContent: 'Total' }), el('span', { textContent: money(jobTotal(j)) })),
    can(j, 'accept', role) ? button('Accept the quote', () => { j.quote.acceptedAt = Date.now(); move(j, 'accept', 'Customer accepted the quote on the tracking page.'); log(j, 'Accepted on the tracking page.', 'status', c.name); say(c.id, 'customer', 'I accept the quote.'); commit(); toast('Thank you. We will book your visit now.'); }, 'btn--primary btn--big') : null,
    null));
  if (j.quote && !['new', 'quoted', 'cancelled'].includes(j.status)) { const p = j.payment, owes = due(j), wn = w ? first(w.name) : 'the service person';
    const online = () => openDialog('Pay online', el('div', { className: 'form' }, el('p', { textContent: `Amount: ${money(owes)}` }), el('p', { className: 'note note--info', textContent: 'This is a demo. No card details are asked for or kept. A live version opens a secure page from a payment provider here.' }),
      el('div', { className: 'row', style: 'justify-content:flex-end' }, button('Cancel', () => dlg.close()), button(`Pay ${money(owes)} (demo)`, () => { p.choice = 'online'; pay(j, 'Online', owes, Date.now()); log(j, `Paid ${money(owes)} online.`, 'payment', c.name); say(c.id, 'system', `Payment received: ${money(owes)} online. Thank you.`); dlg.close(); commit(); toast('Payment received. Thank you.'); }, 'btn--primary'))));
    blocks.push(el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: 'Payment' }),
      covered && jobTotal(j) <= 0 ? el('p', { className: 'note note--ok', textContent: `Covered by your annual contract ${c.contract ? c.contract.no : ''}. There is nothing to pay.` }) : owes <= 0 ? el('p', { className: 'note note--ok', textContent: `Paid in full by ${p.method.toLowerCase()}. Thank you.` }) : [el('p', { textContent: `${money(owes)} to pay.${p.amount ? ` ${money(p.amount)} already received.` : ''}` }),
        p.choice === 'cash' ? [el('p', { className: 'note note--info', textContent: `You chose cash. Please pay ${wn} ${money(owes)} when the work is finished. They will confirm it on their phone.` }), button('Pay online instead', online)]
          : [button('Pay online now', online, 'btn--primary btn--big'), button(`No card? Pay cash to ${wn}`, () => { p.choice = 'cash'; log(j, 'Customer chose to pay cash to the service person.', 'payment', c.name); say(c.id, 'customer', 'I will pay in cash.'); commit(); toast('Noted. Please keep the exact amount ready.'); }, 'btn--big')]])); }
  for (const e of (j.extra || []).filter(x => x.status === 'pending')) blocks.push(el('div', { className: 'card' }, el('h3', { textContent: 'Extra work found' }), el('p', { textContent: `${w ? w.name : 'The service person'} found: ${e.desc}. Price: ${money(e.price)}.` }), el('div', { className: 'row', style: 'margin-top:10px' },
    button('Approve', () => { e.status = 'approved'; settle(j); log(j, `Customer approved extra work: ${e.desc}, ${money(e.price)}.`, 'price', c.name); log(j, `Customer approved the extra work: ${e.desc}.`, 'extra', c.name); say(c.id, 'customer', `Approved: ${e.desc}.`); commit(); }, 'btn--primary'), button('Decline', () => { e.status = 'declined'; log(j, `Customer declined extra work: ${e.desc}.`, 'extra', c.name); say(c.id, 'customer', `Declined: ${e.desc}.`); commit(); }))));
  if (j.photos.length) blocks.push(el('div', { className: 'card' }, el('h3', { textContent: 'Photos of the work' }), photoStrip(j)));
  if (['done', 'closed'].includes(j.status)) { let stars = j.rating ? j.rating.stars : 0; const comment = input(j.rating ? j.rating.comment : '', { placeholder: 'Anything to add? (optional)' }); const row = el('div', { className: 'stars', role: 'group', ariaLabel: 'Rating' }); const draw = () => row.replaceChildren(...[1, 2, 3, 4, 5].map(n => { const b = el('button', { type: 'button', textContent: '★', className: n <= stars ? 'is-on' : '', ariaLabel: `${n} star${n === 1 ? '' : 's'}` }); b.addEventListener('click', () => { stars = n; draw(); }); return b; })); draw();
    blocks.push(el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: j.rating ? 'Your rating' : 'How did we do?' }), row, comment, button(j.rating ? 'Update rating' : 'Send rating', () => { if (!stars) return toast('Choose 1 to 5 stars.'); j.rating = { stars, comment: comment.value.trim(), at: Date.now() }; log(j, `Customer rated the job ${stars} out of 5.${comment.value.trim() ? ` "${comment.value.trim()}"` : ''}`, 'rating', c.name); commit(); toast('Thank you for the rating.'); }, 'btn--primary'))); }
  return el('div', { className: 'phone' }, ui.track ? null : el('div', { className: 'card' }, field('Demo: which customer\'s tracking page', pick), el('p', { className: 'muted small', style: 'margin-top:6px', textContent: 'A real customer gets a link to one job only and never sees this box.' })), blocks);
}

// ---------- manager ----------
function managerView() {
  const now = Date.now(), m = metrics(state, now), a = alerts(state, now);
  const tile = (n, l, tone = '') => el('div', { className: `tile ${tone}` }, el('b', { textContent: n }), el('span', { className: 'muted small', textContent: l }));
  const bars = (rows, f) => { const max = Math.max(1, ...rows.map(r => r.v)); return el('div', { className: 'bars' }, rows.map(r => { const i = el('i'); i.style.width = `${(r.v / max) * 100}%`; return el('div', { className: 'bars__row' }, el('span', { textContent: r.name }), el('strong', { textContent: f(r) }), el('div', { className: 'bars__bar' }, i)); })); };
  return [el('div', { className: 'tiles' }, tile(m.open, 'Open jobs'), tile(m.late, 'Running late', m.late ? 'is-late' : ''), tile(m.unassigned, 'Confirmed, not assigned', m.unassigned ? 'is-warn' : ''), tile(m.doneWeek, 'Finished in 7 days'),
    tile(m.medianHours === null ? 'n/a' : m.medianHours < 48 ? `${Math.round(m.medianHours)} h` : `${Math.round(m.medianHours / 24)} d`, 'Typical time, request to done'), tile(m.firstTime === null ? 'n/a' : `${Math.round(m.firstTime * 100)}%`, 'Fixed on the first visit'), tile(m.repeats, 'Call-backs within 30 days', m.repeats ? 'is-warn' : ''),
    tile(m.rating === null ? 'n/a' : `${m.rating.toFixed(1)} / 5`, `Customer rating (${m.rated})`), tile(money(m.billed), 'Billed on finished jobs'), tile(money(m.unpaid), 'Still unpaid', m.unpaid > 0 ? 'is-warn' : '')),
    el('div', { className: 'cols2' }, el('div', { className: 'card' }, el('h3', { textContent: `Needs attention (${a.length})` }), alertList(a.slice(0, 10))),
      el('div', { className: 'card' }, el('h3', { textContent: 'Service people' }), el('div', { className: 'tablewrap' }, el('table', { className: 'data' }, el('thead', {}, el('tr', {}, ['Name', 'Open', 'Finished', 'Return visits', 'Rating'].map(t => el('th', { textContent: t })))), el('tbody', {}, m.byWorker.map(w => el('tr', {}, el('td', { textContent: w.name }), el('td', { textContent: w.open }), el('td', { textContent: w.done }), el('td', { textContent: w.revisits }), el('td', { textContent: w.rating === null ? 'n/a' : w.rating.toFixed(1) }))))))),
      el('div', { className: 'card' }, el('h3', { textContent: 'Jobs by service' }), bars(m.byService.map(s => ({ name: s.name, v: s.count, value: s.value })), r => `${r.v} · ${money(r.value)}`)),
      el('div', { className: 'card' }, el('h3', { textContent: 'Jobs by stage' }), bars(m.byStage.map(s => ({ name: s.name, v: s.count })), r => r.v)),
      el('div', { className: 'card' }, el('h3', { textContent: 'Sign-ins and access' }), (state.access || []).length ? el('ul', { className: 'timeline' }, state.access.slice(0, 30).map(x => el('li', { className: x.ok ? '' : 'bad' }, `${x.who}: ${x.text}`, el('time', { textContent: stamp(x.at) })))) : el('p', { className: 'muted small', textContent: 'No sign-ins recorded yet.' })))];
}

// ---------- shell ----------
// ---------- signing in ----------
// Demo login: names and 4-digit PINs kept in this browser. It shows how access is split, it is not security.
// A live version checks the PIN on a server (Firebase or Supabase sign-in) and the server decides what each person may read.
const WHO_KEY = 'service-desk:who', THEME_KEY = 'service-desk:theme';
const accounts = kind => (kind === 'worker' ? state.workers.map(w => ({ id: w.id, name: w.name, pin: w.pin, kind: 'worker', label: `${w.name} · ${w.skill}` })) : state.agents.map(a => ({ id: a.id, name: a.name, pin: a.pin, kind: a.role || 'agent', label: `${a.name} · ${a.role === 'manager' ? 'Manager' : 'Agent'}` })));
const account = u => (u ? accounts(u.kind === 'worker' ? 'worker' : 'office').find(a => a.id === u.id) || null : null);
const access = (who, text, ok = true) => { const fresh = load(); state.access = [{ at: Date.now(), who, text, ok }, ...(fresh.access || [])].slice(0, 60); if (ui.stale) { takeIn({ ...fresh, access: state.access }); ui.stale = false; } save(state); remember(); };
function signIn(a) { ui.user = { kind: a.kind, id: a.id }; ui.fails = 0; try { sessionStorage.setItem(WHO_KEY, JSON.stringify(ui.user)); } catch (e) { /* stays signed in until the tab closes */ } applyUser(); access(a.name, 'Signed in.'); render(); }
function signOut(why = 'Signed out.') { const a = account(ui.user); if (a) access(a.name, why); ui.user = null; view.job = ''; try { sessionStorage.removeItem(WHO_KEY); } catch (e) { /* nothing kept */ } if (dlg.open) dlg.close(); render(); }
function applyUser() { const u = ui.user; if (!u) return; if (u.kind === 'worker') { view.role = 'worker'; view.worker = u.id; } else { view.role = 'agent'; view.agent = u.id; ui.tab = u.kind === 'manager' ? 'overview' : 'inbox'; } }
function loginView() {
  const pre = /^#me=(\w+)-(\w+)$/.exec(location.hash), mine = pre && state.workers.find(w => w.id === pre[1] && w.key === pre[2]);
  let kind = ui.loginKind || (mine ? 'worker' : 'office');
  const who = el('select', { ariaLabel: 'Your name' }), pin = input('', { type: 'password', inputMode: 'numeric', maxLength: 4, autocomplete: 'off', placeholder: '4-digit PIN', ariaLabel: 'PIN' }), err = el('p', { className: 'note note--late', hidden: true });
  const fill = () => { who.replaceChildren(...accounts(kind).map(a => el('option', { value: a.id, textContent: a.label }))); if (mine && kind === 'worker') { who.value = mine.id; who.disabled = true; } else who.disabled = false; };
  const seg = el('div', { className: 'seg', role: 'group', ariaLabel: 'Account type' }), drawSeg = () => seg.replaceChildren(...[['office', 'Office'], ['worker', 'Service person']].map(([k, t]) => { const b = el('button', { type: 'button', textContent: t, className: kind === k ? 'is-on' : '' }); b.setAttribute('aria-pressed', kind === k); b.addEventListener('click', () => { kind = ui.loginKind = k; drawSeg(); fill(); pin.value = ''; err.hidden = true; }); return b; }));
  const go = () => { const now = Date.now(), a = accounts(kind).find(x => x.id === who.value);
    if (ui.lockedUntil > now) { err.textContent = `Too many wrong PINs. Try again in ${Math.ceil((ui.lockedUntil - now) / 1000)} seconds.`; err.hidden = false; return; }
    if (a && pin.value === a.pin) return signIn(a);
    ui.fails = (ui.fails || 0) + 1; access(a ? a.name : 'Unknown', 'Wrong PIN.', false); pin.value = '';
    if (ui.fails >= 5) { ui.lockedUntil = now + 30e3; ui.fails = 0; err.textContent = 'Too many wrong PINs. Sign-in is paused for 30 seconds.'; } else err.textContent = `That PIN is not right. ${5 - ui.fails} tries left.`;
    err.hidden = false; };
  pin.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  drawSeg(); fill();
  const eg = state.jobs.find(j => j.status === 'quoted') || state.jobs[0];
  return el('div', { className: 'login' }, el('div', { className: 'card login__card' }, el('div', { className: 'brand' }, el('span', { className: 'brand__mark', ariaHidden: 'true' }), el('div', {}, el('strong', { textContent: state.company }), el('span', { className: 'muted small', textContent: 'Job desk for maintenance teams' }))),
    el('h1', { textContent: mine ? `Hello ${mine.name}, sign in` : 'Sign in' }), seg, field('Your name', who), field('PIN', pin), err, button('Sign in', go, 'btn--primary btn--big'),
    el('p', { className: 'muted small', textContent: 'Agents see the desk. A service person sees only their own jobs. Customers do not sign in, they get a tracking link.' })),
    el('div', { className: 'card login__card demo-logins' }, el('strong', { textContent: 'Demo logins' }), el('table', { className: 'lines' }, el('tbody', {}, [...accounts('office'), ...accounts('worker')].map(a => el('tr', {}, el('td', { textContent: a.label }), el('td', { className: 'num', textContent: a.pin }))))),
      el('a', { href: trackLink(eg), target: '_blank', rel: 'noopener', textContent: 'Open an example customer tracking page' }), el('p', { className: 'muted small', textContent: 'Tip: sign in as an agent in one tab and a service person in another. Changes show in both.' })));
}
function searchBox() {
  const q = input('', { type: 'search', placeholder: 'Search jobs, customers, phone', ariaLabel: 'Search' }), out = el('div', { className: 'search__out', hidden: true });
  q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); if (t.length < 2) { out.hidden = true; return; }
    const hits = state.jobs.filter(j => { const c = customer(j.customer); return [j.id, j.title, j.desc, c.name, c.phone, c.address, c.id].some(x => String(x || '').toLowerCase().includes(t)); }).sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
    out.replaceChildren(...(hits.length ? hits.map(j => { const b = el('button', { type: 'button' }, el('span', {}, el('strong', { textContent: `${j.id} · ${j.title}` }), el('span', { className: 'muted small', textContent: ` ${customer(j.customer).name}` })), pill(j)); b.addEventListener('click', () => openJob(j)); return b; }) : [el('p', { className: 'muted small', textContent: 'Nothing found.' })])); out.hidden = false; });
  q.addEventListener('keydown', e => { if (e.key === 'Escape') { q.value = ''; out.hidden = true; } });
  q.addEventListener('blur', () => setTimeout(() => { out.hidden = true; }, 200));
  return el('div', { className: 'search' }, q, out);
}
function render() {
  const now = Date.now();
  if (ui.user && !account(ui.user)) ui.user = null;
  const v = ui.track ? 'customer' : !ui.user ? 'login' : ui.user.kind === 'worker' ? 'worker' : 'agent', office = v === 'agent', boss = office && ui.user.kind === 'manager';
  view.role = v === 'login' ? 'agent' : v;
  document.body.classList.toggle('is-locked', !office);
  // on a phone an open chat or job takes the whole screen, like a messaging app
  document.body.classList.toggle('is-focus', office && ui.tab === 'inbox' && Boolean(ui.pane) && ui.pane !== 'list');
  $('company').textContent = state.company;
  document.title = state.company;
  const tabs = boss ? [['overview', 'Overview'], ...TABS] : TABS;
  if (office && !tabs.some(t => t[0] === ui.tab)) ui.tab = tabs[0][0];
  const a = office ? alerts(state, now) : [];
  const navBtn = (text, on, fn, count = 0) => { const b = el('button', { className: on ? 'is-on' : '' }, el('span', { textContent: text }), count ? el('span', { className: 'count', textContent: count }) : null); b.setAttribute('aria-pressed', on); b.addEventListener('click', fn); return b; };
  $('nav').replaceChildren(...(office ? tabs.map(([k, t]) => navBtn(t, ui.tab === k, () => { ui.tab = k; if (k === 'inbox') ui.pane = 'list'; render(); window.scrollTo(0, 0); }, k === 'inbox' ? state.jobs.filter(j => j.status === 'new').length : k === 'payments' ? (x => x.toSend + x.forAccounts)(receivables(state, now)) : k === 'schedule' ? state.jobs.filter(j => ['confirmed', 'revisit'].includes(j.status)).length : 0)) : []));
  const acc = account(ui.user);
  $('userbox').replaceChildren(...(office ? [face(acc.name), el('div', {}, el('strong', { textContent: acc.name }), el('span', { className: 'small', textContent: boss ? 'Manager' : 'Agent' })), button('Sign out', () => signOut(), 'btn--ghost btn--small')] : []));
  $('page-title').textContent = office ? tabs.find(t => t[0] === ui.tab)[1] : state.company;
  $('top-actions').replaceChildren(...[office ? searchBox() : null, a.length ? Object.assign(el('button', { className: `bell ${a[0].tone === 'late' ? 'is-late' : ''}`, textContent: `${a.length} need${a.length === 1 ? 's' : ''} attention` }), { onclick() { openDialog('Needs attention', alertList(a)); } }) : null,
    v === 'worker' ? [face(acc.name), button('Sign out', () => signOut(), 'btn--small')] : null, v === 'login' || v === 'customer' ? themeButton('btn--small') : null].flat().filter(Boolean));
  $('app').className = `app app--${v}${office ? ` app--${ui.tab}` : ''}`;
  $('app').replaceChildren(...[v === 'login' ? loginView() : v === 'worker' ? workerView() : v === 'customer' ? customerView() : ui.tab === 'overview' ? managerView() : agentView()].flat(Infinity));
  requestAnimationFrame(() => document.querySelectorAll('.thread--mini').forEach(t => { t.scrollTop = t.scrollHeight; }));
}
// ---------- theme ----------
function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* not kept */ } document.querySelectorAll('.themebtn').forEach(b => { b.textContent = t === 'dark' ? 'Light mode' : 'Dark mode'; }); }
function themeButton(kind) { const b = button(document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'), `themebtn ${kind}`); return b; }
{ let t = 'dark'; try { t = localStorage.getItem(THEME_KEY) || 'dark'; } catch (e) { /* default */ } document.documentElement.dataset.theme = t; $('side-tools').prepend(themeButton('btn--ghost btn--small')); }

$('btn-reset').addEventListener('click', e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to reset'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Reset demo'; }, 4000); return; } state = reset(); remember(); ui.chat = ''; delete b.dataset.sure; b.textContent = 'Reset demo'; commit(); toast('Demo data restored.'); });
// a customer's tracking link opens straight on their one job, with no sign-in
{ const m = /^#track=(J-\d+)$/.exec(location.hash); if (m && jobById(m[1])) { view.job = m[1]; ui.track = m[1]; } }
try { ui.user = JSON.parse(sessionStorage.getItem(WHO_KEY) || 'null'); } catch (e) { ui.user = null; }
{ const m = /^#me=(\w+)-/.exec(location.hash); if (m && ui.user && ui.user.id !== m[1]) ui.user = null; }
applyUser();
remember();
addEventListener('hashchange', () => location.reload());
// another tab changed the data (an agent in one tab, a service person in the other): show it here too
const busy = () => dlg.open || ['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement || {}).tagName);
const refresh = () => { takeIn(load()); remember(); ui.stale = false; render(); };
addEventListener('storage', e => { if (e.key && !e.key.startsWith('service-desk:v')) return; if (busy()) ui.stale = true; else refresh(); });
addEventListener('focusout', () => setTimeout(() => { if (ui.stale && !busy()) refresh(); }, 50));
dlg.addEventListener('close', () => setTimeout(() => { if (ui.stale && !busy()) refresh(); }, 50));
// sign out after 15 minutes without a click or a key
{ let last = Date.now(); for (const ev of ['click', 'keydown', 'touchstart']) addEventListener(ev, () => { last = Date.now(); }, { passive: true }); setInterval(() => { if (ui.user && Date.now() - last > 15 * 60e3) { signOut('Signed out after 15 minutes without activity.'); toast('Signed out after 15 minutes without activity.'); } }, 30e3); }
render();
