// Voyager — generic UI building blocks, reusable on any screen: panels, buttons, hover cards (the resource cards on
// the top bar and the hint cards for any element). Game-specific display pieces are in js/ui-parts.js.

Object.assign(UI, {
  // ---- containers and buttons ----
  panel(title, body, cls = '') { return `<section class="panel ${cls}"><h2>${title}</h2>${body}</section>`; },
  // A button that runs Game.actions[act](a) when clicked.
  btn(label, act, a = '', disabled = false, cls = '', title = '') {
    return `<button class="btn ${cls}" data-act="${act}" data-a="${a}" ${disabled ? 'disabled' : ''}${title ? ` title="${U.esc(title)}"` : ''}>${label}</button>`;
  },
  // A row of small buttons where one is chosen: list = [[value, label, hover text?], …]; the one equal to cur is on.
  seg(act, list, cur) {
    return list.map(([v, l, t]) => `<button class="btn small${cur === v ? ' on' : ''}" data-act="${act}" data-a="${v}"${t ? ` title="${U.esc(t)}"` : ''}>${l}</button>`).join('');
  },
  // A small toggle showing On / Off.
  onOff(on, act) { return this.btn(on ? 'On' : 'Off', act, '', false, 'small ' + (on ? 'on' : '')); },
  // A 0–100 % slider for a 0–1 value (input events go to the data-input handlers in js/main.js).
  slider(v, input, label) { return `<input type="range" min="0" max="100" value="${Math.round(v * 100)}" data-input="${input}" aria-label="${label}" class="slider">`; },
  // A label and a value on one line.
  kv(label, value) { return `<div class="kv"><span>${label}</span>${value}</div>`; },

  // ---- bars and small texts ----
  // A progress bar filled to pct (0–100); tag 'span' for one inside inline content. (UI.bar is a ship's stat bar, ui-ships.js.)
  progressBar(pct, cls = '', tag = 'div') { return `<${tag} class="bar ${cls}"><i style="width:${pct}%"></i></${tag}>`; },
  // A construction site's progress ({ eta, total } in Cycles).
  buildBar(c, tag = 'div') { return this.progressBar((c.total - c.eta) / c.total * 100, 'build-bar', tag); },
  // "1 Cycle", "3 Cycles"
  cycles(n) { return `${n} Cycle${n > 1 ? 's' : ''}`; },
  // Why something can't be done, in red, unless it is one of the reasons the button already makes plain (shown is
  // the list of those, e.g. 'Not enough resources'); after = text appended when shown (e.g. '<br>').
  why(why, shown = ['Not enough resources'], after = '', cls = 'bad') { return why && !shown.includes(why) ? `<small class="${cls}">${why}</small>${after}` : ''; },

  // ---- hover cards ----

  // Every hover text in the game is shown as a hover card in the style of the resource cards (#hint, styled like
  // #tip). For new code: put ${UI.hint('text', 'Optional heading')} into an element's tag. Plain title="…"
  // attributes are picked up as well: on the first hover the title moves to data-hint (so the browser's own
  // tooltip never shows) and the card appears. Text with " · " between three or more parts is shown as a list; a
  // short first sentence ("Name: …" or "Short. More text") becomes the heading.
  hint(text, head) { return `data-hint="${U.esc(text)}"${head ? ` data-hint-head="${U.esc(head)}"` : ''}`; },

  // The card's content: an optional heading, then paragraphs, or a list for " · "-separated text.
  hintHtml(text, head) {
    let body = String(text || '').trim();
    if (!head) {
      const m = /^([^.:·]{2,40})(?::\s+|\.\s+)(.+)$/s.exec(body);
      if (m) { head = m[1]; body = m[2]; }
    }
    const parts = body.split(' · ').map((s) => s.trim()).filter(Boolean);
    const main = parts.length >= 3 ? `<ul class="hint-list">${parts.map((s) => `<li>${U.esc(s)}</li>`).join('')}</ul>`
      : body.split('\n').map((s) => `<p>${U.esc(s)}</p>`).join('');
    return (head ? `<div class="hint-head">${U.esc(head)}</div>` : '') + main;
  },

  // Show the hint card for an element (pointer over it, or focus).
  showHint(el) {
    const card = this.$('hint');
    if (!card || !el) return;
    if (el.hasAttribute('title')) { el.dataset.hint = el.getAttribute('title'); el.removeAttribute('title'); }
    const text = el.dataset.hint;
    if (!text) return;
    this.hintEl = el;
    card.innerHTML = el.dataset.hintHtml != null ? `${el.dataset.hintHead ? `<div class="hint-head">${U.esc(el.dataset.hintHead)}</div>` : ''}${el.dataset.hintHtml}` : this.hintHtml(text, el.dataset.hintHead);
    card.classList.add('show');
    this.placeAtCursor(card, el);
  },

  // The element under a hover card was redrawn (the battle board updates while you hover): follow its successor, a
  // battle ship by its data-unit, else close the card.
  rehint() {
    const el = this.hintEl;
    if (!el || el.isConnected) return;
    const next = el.dataset.unit != null ? document.querySelector(`[data-unit="${el.dataset.unit}"]`) : null;
    if (next && next.dataset.hint && (!this.mouse || next.matches(':hover'))) this.showHint(next); else this.hideHint();
  },

  hideHint() { this.hintEl = null; const card = this.$('hint'); if (card) card.classList.remove('show'); },

  // Hover cards sit below and to the right of the cursor (flipped left / up at the screen's edges). Without a
  // known cursor (keyboard focus, touch) they go under the element.
  mouse: null,

  placeAtCursor(card, el) {
    if (!card || !el) return;
    const w = card.offsetWidth, h = card.offsetHeight, W = window.innerWidth, H = window.innerHeight, gap = 14;
    let x, y;
    if (this.mouse && el && el.matches(':hover')) { x = this.mouse.x + gap; y = this.mouse.y + gap + 4; if (x + w > W - 6) x = this.mouse.x - w - gap; if (y + h > H - 6) y = this.mouse.y - h - gap; }
    else { const r = el.getBoundingClientRect(); x = r.left + r.width / 2 - w / 2; y = r.bottom + 8; if (y + h > H - 6) y = r.top - h - 8; }
    card.style.left = Math.max(6, Math.min(W - w - 6, x)) + 'px';
    card.style.top = Math.max(6, Math.min(H - h - 6, y)) + 'px';
  },

  // The card for a resource, a capacity or the rationing warning (data-tip on the element).
  tipHtml(key) {
    const net = Economy.net(), c = net.caps;
    const [kind, k] = key.split(':');
    if (kind === 'res') {
      const d = DATA.resources[k], per = net[k];
      const kindName = { gathered: 'Gathered resource', refined: 'Refined good', points: 'Points', currency: 'Currency' }[d.kind] || '';
      return `<div class="tip-head res-${k}"><span class="tip-ico">${d.icon}</span><div><b>${d.name}</b><small>${kindName}</small></div></div>
        <p>${d.desc}</p>
        <div class="tip-row"><span>In store</span><b>${U.amount(k, G.res[k])}</b></div>
        <div class="tip-row"><span>Per Cycle</span><b class="${per < 0 ? 'neg' : 'pos'}">${per >= 0 ? '+' : ''}${U.rate(k, per)}</b></div>`;
    }
    if (kind === 'cap') {
      const d = DATA.capacities[k], x = c[k], over = x.used > x.cap;
      const pct = x.cap ? Math.min(100, x.used / x.cap * 100) : 100;
      return `<div class="tip-head res-${k}"><span class="tip-ico">${d.icon}</span><div><b>${d.name}</b><small>Capacity · not stored</small></div></div>
        <p>${d.desc}</p>
        <div class="tip-row"><span>Used / available</span><b class="${over ? 'neg' : ''}">${U.fmt(x.used)} / ${U.fmt(x.cap)}</b></div>
        <div class="tip-bar ${over ? 'over' : ''}" style="color:${d.color}"><i style="width:${pct}%"></i></div>
        ${x.ships ? `<div class="tip-row small"><span>Buildings ${U.fmt(x.buildings)} · ships ${U.fmt(x.ships)}</span></div>` : ''}
        ${over ? `<p class="neg small">Over capacity: all production is rationed, down to ${Math.round(c.eff * 100)}%.</p>` : `<p class="muted small">Going over costs a lot: even 1% over cuts all production by about a quarter.</p>`}`;
    }
    return `<div class="tip-head"><span class="tip-ico neg">⚠</span><div><b class="neg">Rationing ${Math.round(c.eff * 100)}%</b><small>Over capacity</small></div></div>
      <p>A capacity is overdrawn (${Math.round((1 / Math.max(0.01, c.ratio) - 1) * 100)}% over), so every colony produces only ${Math.round(c.eff * 100)}% of its output. Rationing is harsh: any overdraw costs a quarter of everything at once, and the rest falls fast with it. Build Power Plants, Habitats or Datacenters, or demolish something.</p>`;
  },

  // The producers / consumers lists under a hover card.
  tipLists(key) {
    const { plus, minus } = Economy.breakdown(key), k = key.split(':')[1];
    const isCap = key.startsWith('cap:'), num = (v) => isCap ? U.fmt1(v) : U.rate(k, v);
    const list = (rows, sign, title, empty) => `<div class="tip-list"><h5>${title}</h5>${rows.length
      ? rows.slice(0, 6).map(([n, v]) => `<div class="tip-row"><span>${U.esc(n)}</span><b class="${sign > 0 ? 'pos' : 'neg'}">${sign > 0 ? '+' : '−'}${num(v)}</b></div>`).join('')
        + (rows.length > 6 ? `<div class="tip-row more"><span>and ${rows.length - 6} more</span></div>` : '')
      : `<div class="tip-row more"><span>${empty}</span></div>`}</div>`;
    return list(plus, 1, isCap ? 'Provided by' : 'Produced by', 'nothing yet')
      + list(minus, -1, isCap ? 'Used by' : 'Consumed by', isCap ? 'nothing' : 'nothing per Cycle (spent on building)');
  },

  // Show the top-bar card for a resource, a capacity or the rationing warning (el has data-tip).
  showTip(el) {
    const tip = this.$('tip');
    if (!tip || !el || !G) return;
    this.tipKey = el.dataset.tip;
    tip.innerHTML = this.tipHtml(this.tipKey) + (this.tipKey === 'ration' ? '' : this.tipLists(this.tipKey));
    tip.classList.add('show');
    this.placeAtCursor(tip, el);
  },

  hideTip() { this.tipKey = null; const tip = this.$('tip'); if (tip) tip.classList.remove('show'); },
});
