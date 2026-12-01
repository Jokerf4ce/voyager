// Voyager — your commander: a name and a portrait made with the face parts of js/faces.js (the same parts as the
// officers and the Face Workshop). Made when a new game starts (right after the difficulty), shown on the Overview,
// editable there at any time. Stored in G.commander = { name, face }. Extends UI (js/ui.js).

const Commander = {
  maxName: 24,
  // the tabs of the editor: which face part, and what its thumbnails zoom in on (art pixels: x, y, w, h)
  tabs: [
    { slot: 'head', name: 'Head', crop: [10, 4, 60, 56] },
    { slot: 'eyes', name: 'Eyes', crop: [16, 20, 48, 20] },
    { slot: 'brows', name: 'Brows', crop: [16, 18, 48, 20] },
    { slot: 'nose', name: 'Nose', crop: [24, 26, 32, 22] },
    { slot: 'mouth', name: 'Mouth', crop: [24, 36, 32, 22] },
    { slot: 'hair', name: 'Hair', crop: [4, 0, 72, 60] },
    { slot: 'beard', name: 'Beard', crop: [14, 30, 52, 32] },
    { slot: 'headgear', name: 'Headgear', crop: [4, 0, 72, 60] },
    { slot: 'outfit', name: 'Outfit', crop: [0, 36, 80, 36] },
    { slot: 'marks', name: 'Marks', crop: [8, 2, 64, 58], multi: true },
    { slot: 'bg', name: 'Background', crop: null },
    { slot: 'colors', name: 'Colours' },
  ],
  colors: { skin: 'Skin', hair: 'Hair', iris: 'Eyes', cloth: 'Clothing', cloth2: 'Shirt', trim: 'Trim', metal: 'Metal', glow: 'Glow', bg: 'Background' },
  swatches: {
    skin: ['#f0d0b4', '#ecc8a8', '#e0b090', '#d0a080', '#c89a78', '#b08870', '#a87858', '#8a5a3c', '#6e4630', '#5e3c28', '#d8c0a8', '#a0b0a0', '#9890b0'],
    hair: ['#1c1410', '#3a2a20', '#6a4024', '#a06030', '#c08040', '#d0b080', '#c0b8b0', '#e8e0d0', '#602020', '#2a3040', '#405030'],
    iris: ['#5a7090', '#6a9ac8', '#4a7a40', '#7a5030', '#3a3a3a', '#50e0f0', '#f0a0ff', '#e04030', '#d0b040'],
    cloth: ['#2e3c4e', '#3a3a44', '#26262e', '#3a2a2a', '#2a3a2a', '#4a2458', '#5a1a1c', '#4a4030', '#202830'],
    cloth2: ['#c8c0b0', '#d8d0b8', '#8a8070', '#6a6a74', '#a89878'],
    trim: ['#d0a040', '#b8b8c0', '#c07040', '#a03030', '#50a0c0'],
    metal: ['#5c5c66', '#3a3a44', '#7a6a50', '#4a5a6a', '#6a3a30'],
    glow: ['#50e0f0', '#f0d070', '#e890ff', '#60f080', '#ff5040', '#f0f0ff'],
    bg: ['#2a2026', '#5a1a1c', '#0c1018', '#24122c', '#1a2a1a', '#2a2418', '#101418', '#3a2a10'],
  },
  // a random name for the dice button (the officer name lists)
  randomName() { return `${U.pick(Officers.first)} ${U.pick(Officers.last)}`; },
  // a random commander (tester games, and the editor's starting point)
  random() { return { name: this.randomName(), face: Officers.face() }; },
  get() { return (typeof G !== 'undefined' && G && G.commander) || null; },
  portrait(size = 160) {
    const c = this.get();
    if (!c) return '';
    return `<img class="px portrait cmd-portrait" src="${Faces.render(c.face)}" width="${size}" height="${Math.round(size * Faces.H / Faces.W)}" alt="">`;
  },
};

Object.assign(UI, {
  cmdDraft: null,   // the commander being edited: { name, face, tab, first }
  // The editor. first: part of starting a new game (no Cancel; Begin the voyage).
  commanderEditor(first = false) {
    const cur = Commander.get();
    if (!this.cmdDraft) this.cmdDraft = Object.assign(JSON.parse(JSON.stringify(cur || Commander.random())), { tab: 'head', first });
    if (first && !cur) this.cmdDraft.name = this.cmdDraft.name || '';
    this.pickingCommander = !!first;
    this.drawCommanderEditor();
  },
  drawCommanderEditor() {
    const d = this.cmdDraft, P = Faces.parts, tab = Commander.tabs.find((t) => t.slot === d.tab) || Commander.tabs[0];
    const W = Faces.W, H = Faces.H, face = d.face;
    const thumb = (spec, crop, maxW) => {
      const [x, y, w, h] = crop || [0, 0, W, H], k = Math.max(1, Math.floor(maxW / w));
      return `<span class="cthumb" style="width:${w * k}px;height:${h * k}px;background-image:url(${Faces.render(spec)});background-size:${W * k}px ${H * k}px;background-position:-${x * k}px -${y * k}px"></span>`;
    };
    let pane = '';
    if (tab.slot === 'colors') {
      pane = `<div class="ccolors">${Object.entries(Commander.colors).map(([k, label]) => {
        const c = Faces.norm((face.colors || {})[k] || Commander.swatches[k][0]);
        return `<div class="ccolor"><span class="small">${label}</span><input type="color" value="${c}" data-input="cmdcolor" data-key="${k}" aria-label="${label}">
          <span class="cswatches">${Commander.swatches[k].map((s) => `<button class="csw ${s === c ? 'on' : ''}" data-act="cmdcolor" data-a="${k}|${s}" style="background:${s}" title="${s}"></button>`).join('')}</span></div>`;
      }).join('')}</div>`;
    } else {
      pane = `<div class="ctiles">${Object.keys(P[tab.slot]).map((n) => {
        const s = JSON.parse(JSON.stringify(face));
        let on;
        if (tab.multi) { on = (s.marks || []).includes(n); s.marks = on ? s.marks : [...(s.marks || []), n]; }
        else { on = (face[tab.slot] || Object.keys(P[tab.slot])[0]) === n; s[tab.slot] = n; }
        return `<button class="ctile ${on ? 'on' : ''}" data-act="cmdopt" data-a="${n}" title="${n}">${thumb(s, tab.crop, 84)}<small>${n}</small></button>`;
      }).join('')}</div>`;
    }
    this.modal(`<div class="cmdedit">
      <div class="cmd-left">
        <small class="cmd-k">${d.first ? 'A new voyage' : 'Your commander'}</small>
        <h2>${d.first ? 'Who leads the Covenant?' : 'Edit your commander'}</h2>
        <img class="px cmd-big" src="${Faces.render(face)}" width="${W * 2}" height="${H * 2}" alt="">
        <label class="cmd-name"><span class="small muted">Name</span>
          <input type="text" maxlength="${Commander.maxName}" value="${U.esc(d.name || '')}" placeholder="Your name" data-input="cmdname" autocomplete="off" spellcheck="false"></label>
        <div class="btnrow">${this.btn('⚄ Random name', 'cmdrandname', '', false, 'small')}${this.btn('⚄ Random face', 'cmdrandom', '', false, 'small')}</div>
        <div class="btnrow cmd-go">${d.first ? '' : this.btn('Cancel', 'cmdcancel', '', false)}${this.btn(d.first ? 'Begin the voyage ▸' : 'Save', 'cmdsave', '', false, 'gold')}</div>
      </div>
      <div class="cmd-right">
        <div class="cmd-tabs">${Commander.tabs.map((t) => `<button class="btn small ${t.slot === d.tab ? 'on' : ''}" data-act="cmdtab" data-a="${t.slot}">${t.name}</button>`).join('')}</div>
        <p class="small muted">${tab.multi ? 'Marks stack: click to add or remove one.' : tab.slot === 'colors' ? 'Pick a swatch or any colour; every colour makes four shades.' : 'Each tile is your face with that choice.'}</p>
        ${pane}
      </div></div>`);
    this.$('modal').querySelector('.modal-box').classList.add('wide', 'cmdbox');
  },
  commanderSet(fn) { fn(this.cmdDraft); this.drawCommanderEditor(); },
  commanderSave() {
    const d = this.cmdDraft;
    if (!d) return;
    const name = String(d.name || '').trim().slice(0, Commander.maxName) || 'The Commander';
    G.commander = { name, face: d.face };
    const first = d.first;
    this.cmdDraft = null; this.pickingCommander = false;
    this.closeModal();
    if (first) Log.add(`${name} takes command of the Last Covenant.`, 'good');
    State.save();
    this.render();
  },
});
