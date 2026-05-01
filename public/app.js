/* WideLife frontend — vanilla JS, no framework */
(function () {
  'use strict';

  const PRESET_COLORS = ['#6366f1', '#10b981', '#06b6d4', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6'];
  const STATUSES = ['idea', 'active', 'paused', 'done', 'archived'];
  const HORIZONS = ['1 month', '3 months', '6 months', '1 year', '5 years', 'life'];

  let state = { goals: [] };
  let stateLoaded = false;
  let currentUser = null;
  let lastFocus = null;
  let openDetailId = null;
  let selectedColor = PRESET_COLORS[0];
  let confirmResolve = null;

  const $ = (sel) => document.querySelector(sel);
  const els = {
    error: $('#error-banner'),
    tabMap: $('#tab-map'),
    tabList: $('#tab-list'),
    viewMap: $('#view-map'),
    viewList: $('#view-list'),
    mapSvg: $('#map-svg'),
    mapNodes: $('#map-nodes'),
    mapWrap: $('#map-wrap'),
    mapCompact: $('#map-compact'),
    mapEmpty: $('#map-empty'),
    mapCount: $('#map-count'),
    listEmpty: $('#list-empty'),
    listCount: $('#list-count'),
    grid: $('#goal-grid'),
    goalModal: $('#goal-modal-backdrop'),
    goalForm: $('#goal-form'),
    goalFormError: $('#goal-form-error'),
    detailBackdrop: $('#detail-backdrop'),
    detailBody: $('#detail-body'),
    detailTitle: $('#detail-title'),
    confirmBackdrop: $('#confirm-backdrop'),
    confirmDesc: $('#confirm-desc'),
    toast: $('#toast'),
    viewAuth: $('#view-auth'),
    authForm: $('#auth-form'),
    authError: $('#auth-error'),
    userArea: $('#user-area'),
    userEmail: $('#user-email'),
    logoutBtn: $('#logout-btn'),
    addGoalBtn: $('#add-goal-btn'),
  };

  /* ---------- helpers ---------- */
  function showError(msg) {
    if (!msg) { els.error.hidden = true; els.error.textContent = ''; return; }
    els.error.hidden = false;
    els.error.textContent = msg;
  }

  let toastTimer = null;
  function toast(msg) {
    els.toast.hidden = false;
    els.toast.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function fmtDate(d) {
    if (!d) return '';
    return d;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag) { return document.createElementNS(SVG_NS, tag); }

  function hexA(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function priorityLabel(p) {
    if (p >= 5) return '★★★ High';
    if (p === 4) return '★★ Med-high';
    if (p === 3) return '★ Medium';
    if (p === 2) return '· Low-med';
    return '· Low';
  }

  async function api(path, opts) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('Request failed: ' + res.status));
    return data;
  }

  function restoreFocus() {
    if (lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === 'function') {
      lastFocus.focus({ preventScroll: true });
    }
    lastFocus = null;
  }

  async function reload() {
    document.body.dataset.loading = '1';
    try {
      showError('');
      const data = await api('/api/state');
      state = data;
      stateLoaded = true;
      render();
      delete document.body.dataset.first;
    } catch (e) {
      if (/401|Not logged in/i.test(e.message)) {
        currentUser = null;
        render();
        if (currentRoute().view !== 'auth') location.hash = '#/login';
        return;
      }
      showError('Could not load your life map. Is the Worker running? (' + e.message + ')');
    } finally {
      delete document.body.dataset.loading;
    }
  }

  async function boot() {
    document.body.dataset.first = '1';
    try {
      const me = await api('/api/auth/me');
      currentUser = me.user;
    } catch (e) {
      currentUser = null;
    }
    updateHeader();
    if (currentUser) {
      if (currentRoute().view === 'auth') location.hash = '#/';
      await reload();
    } else {
      if (currentRoute().view !== 'auth') location.hash = '#/login';
      render();
      delete document.body.dataset.first;
    }
  }

  function updateHeader() {
    const loggedIn = !!currentUser;
    els.userArea.hidden = !loggedIn;
    els.addGoalBtn.style.display = loggedIn ? '' : 'none';
    if (loggedIn) els.userEmail.textContent = currentUser.email;
  }

  function getGoal(id) {
    return state.goals.find((g) => g.id === Number(id));
  }

  /* ---------- routing ---------- */
  function currentRoute() {
    const h = location.hash || '#/';
    if (h.startsWith('#/login')) return { view: 'auth' };
    if (h.startsWith('#/list')) return { view: 'list' };
    const m = h.match(/^#\/goal\/(\d+)/);
    if (m) return { view: 'goal', id: Number(m[1]) };
    return { view: 'map' };
  }

  function render() {
    updateHeader();
    // Logged-out visitors only see the login/signup screen.
    if (!currentUser) {
      els.viewAuth.hidden = false;
      els.viewMap.hidden = true;
      els.viewList.hidden = true;
      closeDetail(true);
      return;
    }
    els.viewAuth.hidden = true;
    const route = currentRoute();
    if (route.view === 'auth') { location.hash = '#/'; return; }
    const isList = route.view === 'list';
    els.viewMap.hidden = isList;
    els.viewList.hidden = !isList;
    els.tabMap.setAttribute('aria-selected', String(!isList));
    els.tabList.setAttribute('aria-selected', String(isList));

    renderMap();
    renderList();

    // Detail dialog driven by hash (open once per goal; re-renders must not steal focus)
    if (route.view === 'goal') {
      const g = getGoal(route.id);
      if (g) {
        if (els.detailBackdrop.hidden || openDetailId !== g.id) openDetail(g.id, true);
      } else { closeDetail(true); }
    } else {
      closeDetail(true);
    }
  }

  window.addEventListener('hashchange', render);
  window.addEventListener('resize', () => { if (!els.viewMap.hidden) renderMap(); });

  /* ---------- map view ---------- */
  function renderMap() {
    const goals = state.goals.filter((g) => g.status !== 'archived');
    els.mapCount.textContent = goals.length ? goals.length + ' direction' + (goals.length === 1 ? '' : 's') : '';
    els.mapCompact.innerHTML = '';
    els.mapNodes.innerHTML = '';
    els.mapSvg.innerHTML = '';
    els.mapWrap.classList.remove('is-loading');

    // Skeleton ghosts while the first load is in flight (no empty-state flash).
    if (!stateLoaded) {
      els.mapEmpty.hidden = true;
      els.mapWrap.style.display = '';
      els.mapWrap.classList.add('is-loading');
      els.mapWrap.style.height = '420px';
      els.mapSvg.setAttribute('viewBox', '0 0 1000 420');
      const meGhost = document.createElement('div');
      meGhost.className = 'me-node skeleton';
      meGhost.style.left = '11%';
      meGhost.style.top = '50%';
      meGhost.setAttribute('aria-hidden', 'true');
      els.mapNodes.appendChild(meGhost);
      [90, 210, 330].forEach((gy) => {
        const ghost = document.createElement('div');
        ghost.className = 'goal-node skeleton';
        ghost.style.left = '42%';
        ghost.style.top = gy + 'px';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.innerHTML = '<div class="sk-line" style="width:65%"></div><div class="sk-line" style="width:40%"></div><div class="sk-block" style="height:8px"></div>';
        els.mapNodes.appendChild(ghost);
      });
      return;
    }

    const empty = goals.length === 0;
    els.mapEmpty.hidden = !empty;
    els.mapWrap.style.display = empty ? 'none' : '';
    if (empty) { return; }

    // Compact mobile list (CSS shows it under 720px)
    for (const g of goals) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'goal-node';
      b.style.setProperty('--goal-color', g.color);
      b.dataset.goalId = g.id;
      if (openDetailId === g.id) b.classList.add('selected');
      b.innerHTML =
        '<div class="node-top"><span class="color-chip" aria-hidden="true"></span><h4>' + esc(g.title) + '</h4></div>' +
        '<div class="meta"><span class="pill"><span class="dot"></span>' + g.progress + '%</span>' +
        '<span class="pill">' + g.subtasks_done + '/' + g.subtasks_total + ' steps</span>' +
        (g.due_date ? '<span class="pill">📅 ' + esc(g.due_date) + '</span>' : '') +
        '<span class="pill">' + esc(priorityLabel(g.priority)) + '</span></div>' +
        '<div class="progress-track" role="progressbar" aria-valuenow="' + g.progress + '" aria-valuemin="0" aria-valuemax="100" aria-label="Progress for ' + esc(g.title) + '"><div class="progress-fill" style="--p:' + (g.progress / 100) + '"></div></div>';
      b.addEventListener('click', () => { location.hash = '#/goal/' + g.id; });
      els.mapCompact.appendChild(b);
    }

    // Desktop SVG map
    const rowH = 118;
    const height = Math.max(420, goals.length * rowH + 120);
    els.mapWrap.style.height = height + 'px';
    els.mapSvg.setAttribute('viewBox', '0 0 1000 ' + height);
    els.mapSvg.setAttribute('preserveAspectRatio', 'none');

    const meX = 110, meY = height / 2;
    const me = document.createElement('div');
    me.className = 'me-node';
    me.style.left = (meX / 10) + '%';
    me.style.top = meY + 'px';
    me.innerHTML = '<div>Me<small>present</small></div>';
    els.mapNodes.appendChild(me);

    const topPad = 70;
    const usable = height - topPad * 2;
    const step = goals.length === 1 ? 0 : usable / (goals.length - 1 || 1);

    goals.forEach((g, i) => {
      const y = goals.length === 1 ? height / 2 : topPad + i * step;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'goal-node';
      node.style.setProperty('--goal-color', g.color);
      node.style.left = '42%';
      node.style.top = y + 'px';
      node.dataset.goalId = g.id;
      if (openDetailId === g.id) node.classList.add('selected');
      node.setAttribute('aria-label', g.title + ', ' + g.progress + ' percent, ' + g.subtasks_done + ' of ' + g.subtasks_total + ' steps done');
      const ringOff = (113.1 * (1 - g.progress / 100)).toFixed(1);
      node.innerHTML =
        '<div class="node-top"><span class="color-chip" aria-hidden="true"></span><h4>' + esc(g.title) + '</h4></div>' +
        '<div class="node-foot"><div class="meta">' +
        '<span class="pill">' + g.subtasks_done + '/' + g.subtasks_total + ' steps</span>' +
        (g.due_date ? '<span class="pill">' + esc(g.due_date) + '</span>' : '') +
        '<span class="pill">' + esc(g.horizon) + '</span></div>' +
        '<span class="ring-wrap"><svg class="progress-ring" width="46" height="46" viewBox="0 0 44 44" role="img" aria-label="Progress for ' + esc(g.title) + ': ' + g.progress + ' percent">' +
        '<circle class="ring-bg" cx="22" cy="22" r="18"></circle>' +
        '<circle class="ring-val" cx="22" cy="22" r="18" stroke-dasharray="113.1" stroke-dashoffset="' + ringOff + '" style="stroke:' + esc(g.color) + '"></circle>' +
        '</svg><span class="ring-label">' + g.progress + '%</span></span></div>';
      node.addEventListener('click', () => { location.hash = '#/goal/' + g.id; });
      els.mapNodes.appendChild(node);

      // Curve from Me to node: soft per-goal gradient, draws itself in on first load
      const x2 = 400, y2 = y;
      const gradId = 'pg-' + g.id;
      const defs = svgEl('defs');
      const grad = svgEl('linearGradient');
      grad.setAttribute('id', gradId);
      grad.setAttribute('x1', '0');
      grad.setAttribute('y1', '0');
      grad.setAttribute('x2', '1');
      grad.setAttribute('y2', '0');
      const stopA = svgEl('stop');
      stopA.setAttribute('offset', '0%');
      stopA.setAttribute('stop-color', hexA(g.color, 0.08));
      const stopB = svgEl('stop');
      stopB.setAttribute('offset', '100%');
      stopB.setAttribute('stop-color', hexA(g.color, 0.75));
      grad.append(stopA, stopB);
      defs.appendChild(grad);
      els.mapSvg.appendChild(defs);

      const path = svgEl('path');
      const d = 'M ' + (meX + 45) + ' ' + meY + ' C 250 ' + meY + ', 260 ' + y2 + ', ' + x2 + ' ' + y2;
      path.setAttribute('d', d);
      path.setAttribute('class', 'goal-path');
      path.setAttribute('pathLength', '1');
      path.setAttribute('stroke', 'url(#' + gradId + ')');
      els.mapSvg.appendChild(path);

      const end = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      end.setAttribute('cx', String(x2));
      end.setAttribute('cy', String(y2));
      end.setAttribute('r', '6');
      end.setAttribute('fill', g.color);
      els.mapSvg.appendChild(end);
    });

    // Future arrow hint
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', '940');
    label.setAttribute('y', '30');
    label.setAttribute('fill', '#9aa3b5');
    label.setAttribute('font-size', '15');
    label.setAttribute('text-anchor', 'end');
    label.textContent = 'future →';
    els.mapSvg.appendChild(label);
  }

  /* ---------- list view ---------- */
  function renderList() {
    // Skeleton cards while the first load is in flight (never on later refreshes).
    if (!stateLoaded) {
      els.listCount.textContent = 'Loading your directions…';
      els.listEmpty.hidden = true;
      els.grid.innerHTML = '';
      for (let i = 0; i < 3; i++) {
        const sk = document.createElement('div');
        sk.className = 'card sk-card skeleton';
        sk.setAttribute('aria-hidden', 'true');
        sk.innerHTML = '<div class="sk-line" style="width:55%"></div><div class="sk-line" style="width:90%"></div><div class="sk-line" style="width:70%"></div><div class="sk-block"></div>';
        els.grid.appendChild(sk);
      }
      return;
    }
    const goals = state.goals;
    els.listCount.textContent = goals.length ? goals.length + ' big direction' + (goals.length === 1 ? '' : 's') : 'A calm overview of everything that matters.';
    els.listEmpty.hidden = goals.length !== 0;
    els.grid.innerHTML = '';
    for (const g of goals) {
      const card = document.createElement('article');
      card.className = 'card';
      card.style.setProperty('--goal-color', g.color);
      card.innerHTML =
        '<div class="card-top"><span class="color-chip" aria-hidden="true"></span><h3>' + esc(g.title) + '</h3></div>' +
        (g.why ? '<p class="why">' + esc(g.why) + '</p>' : '') +
        '<div class="card-meta">' +
          '<span class="badge status-' + esc(g.status) + '">' + esc(g.status) + '</span>' +
          '<span class="badge">P' + g.priority + '</span>' +
          '<span class="badge">' + esc(g.horizon) + '</span>' +
          (g.due_date ? '<span class="badge">📅 ' + esc(g.due_date) + '</span>' : '') +
        '</div>' +
        '<div><div class="card-progress">' + g.progress + '% · ' + g.subtasks_done + '/' + g.subtasks_total + ' steps</div>' +
        '<div class="progress-track" role="progressbar" aria-valuenow="' + g.progress + '" aria-valuemin="0" aria-valuemax="100" aria-label="Progress for ' + esc(g.title) + '"><div class="progress-fill" style="--p:' + (g.progress / 100) + '"></div></div></div>' +
        '<div class="card-actions">' +
          '<button type="button" class="btn btn-small" data-act="open">Open</button>' +
          '<button type="button" class="btn btn-small" data-act="edit">Edit</button>' +
          '<button type="button" class="btn btn-small" data-act="del">Delete</button>' +
        '</div>';
      card.querySelector('[data-act="open"]').addEventListener('click', () => { location.hash = '#/goal/' + g.id; });
      card.querySelector('[data-act="edit"]').addEventListener('click', () => openGoalModal(g));
      card.querySelector('[data-act="del"]').addEventListener('click', async () => {
        const ok = await confirmDialog('Delete “' + g.title + '”?', 'This removes the goal and all its subtasks. This cannot be undone.');
        if (!ok) return;
        try { await api('/api/goals/' + g.id, { method: 'DELETE' }); toast('Goal deleted'); await reload(); }
        catch (e) { showError(e.message); }
      });
      els.grid.appendChild(card);
    }
  }

  /* ---------- add / edit modal ---------- */
  function renderSwatches(selected) {
    const wrap = $('#goal-colors');
    wrap.innerHTML = '';
    PRESET_COLORS.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(c === selected));
      b.setAttribute('aria-label', 'Color ' + c);
      b.addEventListener('click', () => { selectedColor = c; renderSwatches(c); });
      wrap.appendChild(b);
    });
  }

  function openGoalModal(goal) {
    lastFocus = document.activeElement;
    els.goalForm.reset();
    els.goalFormError.hidden = true;
    $('#goal-id').value = goal ? goal.id : '';
    $('#goal-modal-title').textContent = goal ? 'Edit goal' : 'New goal';
    if (goal) {
      $('#goal-title').value = goal.title;
      $('#goal-why').value = goal.why || '';
      $('#goal-status').value = goal.status;
      $('#goal-priority').value = String(goal.priority);
      $('#goal-horizon').value = goal.horizon;
      $('#goal-due').value = goal.due_date || '';
      selectedColor = goal.color || PRESET_COLORS[0];
    } else {
      selectedColor = PRESET_COLORS[state.goals.length % PRESET_COLORS.length];
    }
    renderSwatches(selectedColor);
    els.goalModal.hidden = false;
    setTimeout(() => $('#goal-title').focus(), 30);
  }

  function closeGoalModal() { els.goalModal.hidden = true; restoreFocus(); }

  els.goalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#goal-id').value;
    const title = $('#goal-title').value.trim();
    if (!title) {
      els.goalFormError.hidden = false;
      els.goalFormError.textContent = 'Please give your goal a title.';
      return;
    }
    const payload = {
      title,
      why: $('#goal-why').value.trim(),
      status: $('#goal-status').value,
      priority: Number($('#goal-priority').value),
      horizon: $('#goal-horizon').value,
      color: selectedColor,
      due_date: $('#goal-due').value || null,
    };
    try {
      if (id) await api('/api/goals/' + id, { method: 'PATCH', body: JSON.stringify(payload) });
      else await api('/api/goals', { method: 'POST', body: JSON.stringify(payload) });
      closeGoalModal();
      toast(id ? 'Goal updated' : 'New direction added');
      await reload();
    } catch (err) {
      els.goalFormError.hidden = false;
      els.goalFormError.textContent = err.message;
    }
  });

  /* ---------- detail panel ---------- */
  function openDetail(id, fromHash) {
    const g = getGoal(id);
    if (!g) return;
    if (els.detailBackdrop.hidden) lastFocus = document.activeElement;
    openDetailId = g.id;
    renderDetail(g);
    renderMap();
    els.detailBackdrop.hidden = false;
    if (!fromHash) { /* hash already set by caller */ }
    const closeBtn = els.detailBackdrop.querySelector('[data-action="close-detail"]');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function closeDetail(silent) {
    els.detailBackdrop.hidden = true;
    openDetailId = null;
    if (!silent) {
      if (currentRoute().view === 'goal') location.hash = '#/';
      restoreFocus();
    }
  }

  function renderDetail(g) {
    els.detailTitle.textContent = g.title;
    const body = els.detailBody;
    body.innerHTML =
      '<div class="detail-meta">' +
        '<span class="badge status-' + esc(g.status) + '">' + esc(g.status) + '</span>' +
        '<span class="badge">' + g.progress + '% complete</span>' +
        '<span class="badge">' + g.subtasks_done + '/' + g.subtasks_total + ' steps</span>' +
      '</div>' +
      '<div class="progress-track" role="progressbar" aria-valuenow="' + g.progress + '" aria-valuemin="0" aria-valuemax="100" aria-label="Overall progress"><div class="progress-fill" style="--p:' + (g.progress / 100) + ';background:' + esc(g.color) + '"></div></div>' +
      '<div class="detail-grid">' +
        '<div class="field"><label for="d-title">Title</label><input id="d-title" value="' + esc(g.title) + '" maxlength="200" /></div>' +
        '<div class="field"><label for="d-due">Due date</label><input id="d-due" type="date" value="' + esc(g.due_date || '') + '" /></div>' +
        '<div class="field"><label for="d-status">Status</label><select id="d-status">' +
          STATUSES.map((s) => '<option value="' + s + '"' + (s === g.status ? ' selected' : '') + '>' + s + '</option>').join('') +
        '</select></div>' +
        '<div class="field"><label for="d-priority">Priority</label><select id="d-priority">' +
          [1, 2, 3, 4, 5].map((p) => '<option value="' + p + '"' + (p === g.priority ? ' selected' : '') + '>' + p + '</option>').join('') +
        '</select></div>' +
        '<div class="field"><label for="d-horizon">Horizon</label><select id="d-horizon">' +
          HORIZONS.map((h) => '<option value="' + esc(h) + '"' + (h === g.horizon ? ' selected' : '') + '>' + esc(h) + '</option>').join('') +
        '</select></div>' +
        '<div class="field"><label for="d-color">Color</label><select id="d-color">' +
          PRESET_COLORS.map((c) => '<option value="' + c + '"' + (c === g.color ? ' selected' : '') + '>' + c + '</option>').join('') +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label for="d-why">Why / vision</label><textarea id="d-why" rows="2">' + esc(g.why || '') + '</textarea></div>' +
      '<p class="form-error" id="d-error" role="alert" hidden></p>' +
      '<h4>Small steps</h4>' +
      '<ul class="subtasks" id="d-subs"></ul>' +
      '<form class="add-sub" id="d-addsub"><label for="d-newsub" class="muted" style="position:absolute;left:-9999px">New step</label>' +
      '<input id="d-newsub" placeholder="Add a small step…" maxlength="300" autocomplete="off" />' +
      '<button class="btn btn-primary" type="submit">Add</button></form>' +
      '<div class="danger-zone"><span class="muted">Done with this direction?</span>' +
      '<button class="btn btn-danger btn-small" type="button" id="d-delete">Delete goal</button></div>';

    const patch = async (payload) => {
      try {
        await api('/api/goals/' + g.id, { method: 'PATCH', body: JSON.stringify(payload) });
        await reload();
        const updated = getGoal(g.id);
        if (updated) renderDetail(updated);
      } catch (e) { const er = $('#d-error'); er.hidden = false; er.textContent = e.message; }
    };

    $('#d-title').addEventListener('change', (e) => {
      const v = e.target.value.trim();
      if (!v) { e.target.value = g.title; return; }
      patch({ title: v });
    });
    $('#d-why').addEventListener('change', (e) => patch({ why: e.target.value.trim() }));
    $('#d-status').addEventListener('change', (e) => patch({ status: e.target.value }));
    $('#d-priority').addEventListener('change', (e) => patch({ priority: Number(e.target.value) }));
    $('#d-horizon').addEventListener('change', (e) => patch({ horizon: e.target.value }));
    $('#d-color').addEventListener('change', (e) => patch({ color: e.target.value }));
    $('#d-due').addEventListener('change', (e) => patch({ due_date: e.target.value || null }));

    const ul = $('#d-subs');
    ul.innerHTML = '';
    if (g.subtasks.length === 0) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'No steps yet — add the tiniest first move.';
      ul.appendChild(li);
    }
    for (const s of g.subtasks) {
      const li = document.createElement('li');
      li.className = 'subtask' + (s.done ? ' done' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!s.done;
      cb.setAttribute('aria-label', 'Mark "' + s.title + '" done');
      cb.addEventListener('change', async () => {
        try { await api('/api/subtasks/' + s.id, { method: 'PATCH', body: JSON.stringify({ done: cb.checked ? 1 : 0 }) }); await reload(); const u = getGoal(g.id); if (u) renderDetail(u); }
        catch (e) { showError(e.message); }
      });
      const inp = document.createElement('input');
      inp.className = 'sub-title';
      inp.value = s.title;
      inp.maxLength = 300;
      inp.setAttribute('aria-label', 'Subtask title');
      inp.addEventListener('change', async () => {
        const v = inp.value.trim();
        if (!v) { inp.value = s.title; return; }
        try { await api('/api/subtasks/' + s.id, { method: 'PATCH', body: JSON.stringify({ title: v }) }); await reload(); }
        catch (e) { showError(e.message); }
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn';
      del.style.width = '40px'; del.style.height = '40px';
      del.setAttribute('aria-label', 'Delete subtask ' + s.title);
      del.textContent = '🗑';
      del.addEventListener('click', async () => {
        try { await api('/api/subtasks/' + s.id, { method: 'DELETE' }); await reload(); const u = getGoal(g.id); if (u) renderDetail(u); }
        catch (e) { showError(e.message); }
      });
      li.append(cb, inp, del);
      ul.appendChild(li);
    }

    $('#d-addsub').addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = $('#d-newsub').value.trim();
      if (!v) return;
      try {
        await api('/api/goals/' + g.id + '/subtasks', { method: 'POST', body: JSON.stringify({ title: v }) });
        await reload();
        const u = getGoal(g.id);
        if (u) renderDetail(u);
      } catch (err) { const er = $('#d-error'); er.hidden = false; er.textContent = err.message; }
    });

    $('#d-delete').addEventListener('click', async () => {
      const ok = await confirmDialog('Delete “' + g.title + '”?', 'This removes the goal and all its subtasks.');
      if (!ok) return;
      try {
        await api('/api/goals/' + g.id, { method: 'DELETE' });
        closeDetail();
        location.hash = '#/list';
        toast('Goal deleted');
        await reload();
      } catch (e) { showError(e.message); }
    });
  }

  /* ---------- confirm dialog ---------- */
  function confirmDialog(title, desc) {
    lastFocus = document.activeElement;
    $('#confirm-title').textContent = title;
    els.confirmDesc.textContent = desc || '';
    els.confirmBackdrop.hidden = false;
    const cancelBtn = els.confirmBackdrop.querySelector('[data-action="confirm-no"]');
    if (cancelBtn) cancelBtn.focus({ preventScroll: true });
    return new Promise((resolve) => { confirmResolve = resolve; });
  }
  function resolveConfirm(v) {
    els.confirmBackdrop.hidden = true;
    if (confirmResolve) { confirmResolve(v); confirmResolve = null; }
    restoreFocus();
  }

  /* ---------- global events ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'open-add') openGoalModal(null);
    if (a === 'close-goal-modal') closeGoalModal();
    if (a === 'close-detail') { closeDetail(); }
    if (a === 'confirm-yes') resolveConfirm(true);
    if (a === 'confirm-no') resolveConfirm(false);
  });
  $('#add-goal-btn').addEventListener('click', () => openGoalModal(null));

  els.logoutBtn.addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
    currentUser = null;
    state = { goals: [] };
    location.hash = '#/login';
    render();
    toast('Logged out');
  });

  els.authForm.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b) els.authForm.dataset.mode = b.dataset.mode;
  });

  els.authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = els.authForm.dataset.mode || 'login';
    const email = $('#auth-email').value.trim();
    const password = $('#auth-password').value;
    els.authError.hidden = true;
    if (!email || !password) {
      els.authError.hidden = false;
      els.authError.textContent = 'Enter your email and password.';
      return;
    }
    try {
      const res = await api('/api/auth/' + mode, { method: 'POST', body: JSON.stringify({ email, password }) });
      currentUser = res.user;
      $('#auth-password').value = '';
      location.hash = '#/';
      toast(mode === 'signup' ? 'Account created — welcome!' : 'Welcome back!');
      await reload();
    } catch (err) {
      els.authError.hidden = false;
      els.authError.textContent = err.message;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.confirmBackdrop.hidden) resolveConfirm(false);
      else if (!els.detailBackdrop.hidden) closeDetail();
      else if (!els.goalModal.hidden) closeGoalModal();
    }
  });
  els.goalModal.addEventListener('click', (e) => { if (e.target === els.goalModal) closeGoalModal(); });
  els.detailBackdrop.addEventListener('click', (e) => { if (e.target === els.detailBackdrop) closeDetail(); });
  els.confirmBackdrop.addEventListener('click', (e) => { if (e.target === els.confirmBackdrop) resolveConfirm(false); });

  // Boot: check session first, then load state (or show login).
  boot();
})();
