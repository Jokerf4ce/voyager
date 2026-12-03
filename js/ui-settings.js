// Voyager — the Settings screen and the difficulty picker of a new game.

Object.assign(UI, {
  // Settings: a grid of tiles of one size. The track list and the fleet colours open as full-width drawers right
  // under their tile's row (UI.setOpen, toggled by 'setopen').
  screen_settings() {
    const open = this.setOpen || (this.setOpen = {});
    // a tile of the grid; a button that opens a full-width drawer under the tile's row (UI.setOpen[key])
    const tile = (icon, title, body, cls = '') => `<section class="stile ${cls}"><h4>${icon} ${title}</h4><div class="stile-body">${body}</div></section>`;
    const toggle = (key, label) => `<button class="btn small stoggle ${open[key] ? 'on' : ''}" data-act="setopen" data-a="${key}" aria-expanded="${!!open[key]}">${label} ${open[key] ? '▴' : '▾'}</button>`;
    const playing = Music.timer && Music.tracks.find((t) => t.id === Music.trackId);
    const colors = [['hull', 'Hull'], ['metal', 'Metal'], ['accent', 'Trim'], ['glass', 'Glass'], ['glow', 'Engines'], ['halo', 'Engine glow']];

    const music = tile('♪', 'Music', `
      <div class="srow">${this.onOff(Music.enabled, 'music')}${this.slider(Music.volume, 'volume', 'Music volume')}</div>
      <div class="srow">${[['order', 'In order'], ['shuffle', 'Shuffle'], ['repeat', 'Repeat one']].map(([m, l]) => this.btn(l, 'musicmode', m, false, 'small' + (Music.mode === m ? ' on' : ''))).join('')}</div>
      <div class="srow"><small class="muted snow">${playing ? `♪ ${U.esc(playing.name)}` : 'Nothing playing'}</small>${this.btn('Next ▸▸', 'musicskip', '', !Music.timer, 'small')}${toggle('tracks', `Tracks (${Music.tracks.length})`)}</div>
      <div class="srow"><span ${this.hint('While you fight, a battle track plays; afterwards the music goes back to the track it interrupted.', 'Battle music')}>${this.btn(`⚔ Battle music: ${Music.combatMusic ? 'On' : 'Off'}`, 'musiccombat', '', false, 'small' + (Music.combatMusic ? ' on' : ''))}</span><span ${this.hint('Plays all sound at 24 kHz with a lighter reverb and thinner choir and battle notes: about half the processing. Auto turns it on for phones and tablets. Try it if the sound crackles.', 'Light audio')}>${this.btn(`Light audio: ${{ auto: `Auto (${Music.lite ? 'on' : 'off'})`, light: 'On', full: 'Off' }[Music.perf]}`, 'musicperf', '', false, 'small' + (Music.lite ? ' on' : ''))}</span></div>`);
    const tracks = open.tracks ? `<div class="sdrawer"><div class="tracks">${Music.tracks.map((t) => {
      const now = Music.timer && Music.trackId === t.id;
      return `<div class="track ${now ? 'now' : ''}"><div><b>${now ? '♪ ' : ''}${U.esc(t.name)}</b>${t.combat ? ' <small class="lvl">⚔ battle</small>' : ''}<br><small class="muted">${U.esc(t.mood || '')}</small></div>
        ${this.btn(now ? 'Playing' : '▶ Play', 'musicplay', t.id, now, 'small ' + (now ? 'on' : ''))}</div>`;
    }).join('')}</div></div>` : '';

    const voice = tile('☊', 'Assistant', `
      <div class="srow">${this.onOff(Voice.enabled, 'voice')}${this.slider(Voice.volume, 'voicevol', 'Voice volume')}</div>
      <div class="srow">${this.btn('Subtitles: ' + (Voice.subtitles ? 'On' : 'Off'), 'subtitles', '', false, 'small ' + (Voice.subtitles ? 'on' : ''))}${this.btn('Test', 'voicetest', '', false, 'small')}</div>
      <small class="muted">The ship's AI calls out raids, battles and new colonies.</small>`);
    const sfx = tile('♫', 'Sound effects', `
      <div class="srow">${this.onOff(Sfx.enabled, 'sfx')}${this.slider(Sfx.volume, 'sfxvol', 'Sound effects volume')}</div>
      <small class="muted">Clicks, the End Cycle lever, weapons and hits.</small>`);
    const fleet = tile('✦', 'Fleet colours', `
      <div id="color-preview" class="color-preview">${this.colorPreview()}</div>
      <div class="srow">${toggle('colors', 'Edit colours')}${this.btn('Reset', 'resetcolors', '', false, 'small')}</div>`);
    const colorDrawer = open.colors ? `<div class="sdrawer"><div class="colors">${colors.map(([m, l]) =>
      `<label class="colorpick"><input type="color" value="${DATA.shipPalettes.player[m]}" data-input="shipcolor" data-mat="${m}"><span>${l}</span></label>`).join('')}</div></div>` : '';
    const diff = tile('⚖', 'Difficulty', `<div class="srow"><b class="diff-name d-${G.difficulty || 'learning'}">${State.diff().name}</b></div>
      <small class="muted">${State.diff().level != null ? `Hardened ${Math.round(State.diff().level * 100)} % toward Commander (${AI.foundedColonies()} of ${DATA.difficulty.adaptive.adapt.colonies} colonies). ` : ''}${State.achievementsAllowed() ? 'Achievements can be earned.' : 'No achievements.'} Set when the game starts; it can't be changed.</small>`);
    const save = tile('⛁', 'Save', `
      <div class="srow">${this.btn('Save now', 'save', '', false, 'small')}${this.btn('Export', 'export', '', false, 'small')}${this.btn('Import', 'import', '', false, 'small')}</div>
      <textarea id="savebox" placeholder="Export puts the save here. Paste a save, then Import.">${U.esc(this.saveText || '')}</textarea>`);
    const tut = tile('☰', 'Tutorial', `<div class="srow">${this.btn('Replay tutorial', 'tutorial', '', false, 'small')}</div>
      <small class="muted">The guided tour of every screen, with a practice battle.</small>`);
    const tester = tile('⚗', 'Tester mode', `<div class="srow">${State.slot === 'tester' ? this.btn('Back to the real game', 'slot', 'main', false, 'small gold') : this.btn('Open tester mode', 'slot', 'tester', false, 'small')}</div>
      <small class="muted">Its own save: Cycle 50, extra colonies, ships of every rarity, plenty of resources. Your real game is not touched. Also <code>#tester</code> in the address.</small>`);
    const danger = tile('☠', State.slot === 'tester' ? 'New tester game' : 'New galaxy', `<div class="srow">${this.btn(State.slot === 'tester' ? 'Regenerate the tester game' : 'Abandon and start anew', 'newgame', '', false, 'small danger')}</div>
      <small class="muted">${State.slot === 'tester' ? 'Rolls a fresh tester game.' : 'This voyage is lost for good.'} Voyager v${VERSION.number} (${VERSION.date}) · saves stay in this browser.</small>`, 'sdanger');
    // drawers follow the tile whose row they open under (grid-auto-flow: dense keeps the rows full)
    return this.panel('Settings', `<div class="sgrid">${music}${tracks}${voice}${sfx}${fleet}${colorDrawer}${diff}${save}${tut}${tester}${danger}</div>`);
  },

  // Three ships in the fleet colours (redrawn while the colours are edited).
  colorPreview() {
    return ['fighter', 'frigate', 'battleship'].map((t) => `<img class="px" src="${Sprites.shipImg(t, 'player')}" alt="">`).join('');
  },

  // Shown when a new real game starts. It can't be dismissed: a difficulty has to be picked.
  difficultyPicker() {
    this.pickingDifficulty = true;
    const card = ([id, d]) => `<button class="diffcard d-${id}" ${d.locked ? 'disabled' : `data-act="difficulty" data-a="${id}"`}>
        <h3>${d.name}</h3><em>${U.esc(d.tag)}</em>
        <p>${State.diffText(id, d.desc)}</p>
        <ul>${d.points.map((x) => `<li>${State.diffText(id, x)}</li>`).join('')}</ul>
        ${d.locked ? '<span class="diff-lock">Locked</span>' : ''}</button>`;
    this.modal(`<h2>Choose your difficulty</h2>
      <p class="flavor small">This can't be changed once the voyage has begun.</p>
      <div class="diffcards">${Object.entries(DATA.difficulty).map(card).join('')}</div>`);
    this.$('modal').querySelector('.modal-box').classList.add('wide');
  },
});
