'use strict';

// ── State ─────────────────────────────────────────────────────
const S = {
  view: 'home',
  files: [],
  fileData: null,
  availableTopics: [],
  selectedTopics: new Set(),
  questionCount: 10,
  timerEnabled: false,
  timerMinutes: 30,

  // Active quiz
  questions: [],
  currentIdx: 0,
  answers: [],        // answers[i] = Set<answerId>
  quizStartTime: null,
  timerLeft: 0,
  timerHandle: null,

  // Scoreboard
  session: null,
  history: [],
};

// ── Utils ─────────────────────────────────────────────────────
const el = id => document.getElementById(id);
const qs = (sel, ctx = document) => ctx.querySelector(sel);
const qsa = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function fmt(secs) {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function fmtDate(iso) {
  const d = new Date(iso);
  const dStr = d.toLocaleDateString('sr-RS', { day: 'numeric', month: 'long', year: 'numeric' });
  const tStr = d.toLocaleTimeString('sr-RS', { hour: '2-digit', minute: '2-digit' });
  return `${dStr} u ${tStr}`;
}

function scoreColor(pct) {
  if (pct >= 70) return 'green';
  if (pct >= 40) return 'yellow';
  return 'red';
}

function scoreEmoji(pct) {
  if (pct >= 90) return '🏆';
  if (pct >= 70) return '🎯';
  if (pct >= 50) return '📚';
  return '💪';
}

// ── API ───────────────────────────────────────────────────────
async function apiFetch(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(path, opts);
  return r.json();
}

// ── Router / Render ───────────────────────────────────────────
function go(view) {
  S.view = view;
  render();
}

function render() {
  const app = el('app');
  const views = { home: renderHome, setup: renderSetup, quiz: renderQuiz, scoreboard: renderScoreboard, history: renderHistory };
  const node = views[S.view]?.();
  if (!node) return;
  app.innerHTML = '';
  app.appendChild(node);
  requestAnimationFrame(() => node.classList.add('in'));
}

// ── Modal ─────────────────────────────────────────────────────
function showModal({ icon = '⚠️', title, msg, confirmText = 'Potvrdi', onConfirm }) {
  el('modal-icon').textContent = icon;
  el('modal-title').textContent = title;
  el('modal-msg').textContent = msg;
  el('modal-confirm').textContent = confirmText;
  el('modal-overlay').classList.add('show');

  const close = () => el('modal-overlay').classList.remove('show');
  el('modal-cancel').onclick = close;
  el('modal-confirm').onclick = () => { close(); onConfirm?.(); };
}

// ── Toast ─────────────────────────────────────────────────────
let toastTimer;
function showToast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = Object.assign(document.createElement('div'), { className: 'toast' }); document.body.appendChild(t); }
  t.textContent = msg;
  clearTimeout(toastTimer);
  requestAnimationFrame(() => {
    t.classList.add('show');
    toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
  });
}

// ── ═══════════════════════════════════
//    HOME
// ═══════════════════════════════════
function renderHome() {
  const wrap = mk('div', 'screen screen-home');
  wrap.innerHTML = `
    <div class="home-bg">
      <div class="orb orb-1"></div>
      <div class="orb orb-2"></div>
      <div class="orb orb-3"></div>
    </div>
    <div class="home-content">
      <div class="logo-icon">⚡</div>
      <h1 class="logo-title">QuizMaster</h1>
      <p class="logo-sub">Testiraj svoje znanje</p>
      <div class="home-actions">
        <button class="btn btn-primary btn-xl" id="btn-novo">🚀&nbsp;&nbsp;Novi Kviz</button>
        <button class="btn btn-secondary btn-xl" id="btn-hist">📊&nbsp;&nbsp;Istorija</button>
      </div>
    </div>
  `;
  qs('#btn-novo', wrap).onclick = loadSetup;
  qs('#btn-hist', wrap).onclick = loadHistory;
  return wrap;
}

async function loadSetup() {
  showLoading();
  S.files = await apiFetch('GET', '/api/question-files');
  S.fileData = null;
  S.availableTopics = [];
  S.selectedTopics = new Set();
  go('setup');
}

async function loadHistory() {
  showLoading();
  S.history = await apiFetch('GET', '/api/history');
  go('history');
}

function showLoading() {
  el('app').innerHTML = `
    <div class="loading-full screen in">
      <div class="spinner"></div>
      <p>Učitavanje...</p>
    </div>`;
}

// ── ═══════════════════════════════════
//    SETUP
// ═══════════════════════════════════
function renderSetup() {
  const wrap = mk('div', 'screen screen-setup');

  const maxQ = S.fileData ? getFilteredQuestions().length : 0;
  const clampedCount = Math.min(S.questionCount, maxQ || 9999);

  wrap.innerHTML = `
    <div class="setup-header">
      <button class="btn btn-ghost btn-icon-only" id="setup-back">←</button>
      <h2>Podešavanja Kviza</h2>
    </div>
    <div class="setup-card">
      <!-- File picker -->
      <div class="field">
        <label>Set pitanja</label>
        <select class="select-styled" id="file-select">
          <option value="">— Izaberi fajl —</option>
          ${S.files.map(f => `<option value="${f.filename}"${S.fileData?.filename === f.filename ? ' selected' : ''}>${f.name}</option>`).join('')}
        </select>
      </div>

      <!-- Topics -->
      <div class="field" id="topics-field" style="${S.availableTopics.length ? '' : 'display:none'}">
        <label>Teme (${S.selectedTopics.size === 0 ? 'sve' : S.selectedTopics.size + ' izabrano'})</label>
        <div class="topics-grid" id="topics-grid">
          ${S.availableTopics.map(t => `
            <label class="topic-chip${S.selectedTopics.has(t) ? ' selected' : ''}">
              <input type="checkbox" value="${escHtml(t)}"${S.selectedTopics.has(t) ? ' checked' : ''}>
              <span class="chip-dot"></span>
              ${escHtml(t)}
            </label>
          `).join('')}
        </div>
      </div>

      <!-- Count -->
      <div class="field" id="count-field" style="${S.fileData ? '' : 'display:none'}">
        <label>Broj pitanja</label>
        <div class="slider-row">
          <div class="slider-wrap">
            <input type="range" class="range-input" id="q-slider"
              min="1" max="${maxQ || 1}" value="${Math.min(clampedCount, maxQ || 1)}">
          </div>
          <div class="count-badge" id="count-display">${Math.min(clampedCount, maxQ || 1)}</div>
        </div>
        <div class="questions-info" id="q-info">
          Dostupno pitanja: <strong>${maxQ}</strong>
        </div>
      </div>

      <!-- Timer -->
      <div class="field" id="timer-field" style="${S.fileData ? '' : 'display:none'}">
        <label>Tajmer</label>
        <div class="toggle-row">
          <span class="toggle-label">Vremensko ograničenje</span>
          <label class="toggle">
            <input type="checkbox" id="timer-toggle"${S.timerEnabled ? ' checked' : ''}>
            <span class="toggle-track"></span>
          </label>
        </div>
        <div id="timer-input-wrap" style="${S.timerEnabled ? '' : 'display:none'}" class="timer-input-wrap">
          <input type="number" id="timer-mins" min="1" max="240" value="${S.timerMinutes}">
          <span>minuta za ceo kviz</span>
        </div>
      </div>

      <button class="btn btn-primary btn-start" id="btn-start-quiz"
        ${S.fileData && maxQ > 0 ? '' : 'disabled'}>
        ▶&nbsp; Pokreni Kviz
      </button>
    </div>
  `;

  qs('#setup-back', wrap).onclick = () => go('home');

  // File select
  qs('#file-select', wrap).onchange = async function () {
    if (!this.value) { S.fileData = null; S.availableTopics = []; S.selectedTopics = new Set(); go('setup'); return; }
    showLoading();
    const data = await apiFetch('GET', `/api/questions/${this.value}`);
    data.filename = this.value;
    S.fileData = data;
    S.availableTopics = [...new Set(data.questions.map(q => q.topic).filter(Boolean))];
    S.selectedTopics = new Set();
    S.questionCount = Math.min(10, data.questions.length);
    go('setup');
  };

  // Topics
  qsa('.topic-chip', wrap).forEach(chip => {
    chip.onclick = function () {
      const val = qs('input', this).value;
      if (S.selectedTopics.has(val)) S.selectedTopics.delete(val);
      else S.selectedTopics.add(val);
      go('setup');
    };
  });

  // Slider
  const slider = qs('#q-slider', wrap);
  if (slider) {
    slider.oninput = function () {
      S.questionCount = parseInt(this.value);
      qs('#count-display', wrap).textContent = S.questionCount;
    };
  }

  // Timer
  qs('#timer-toggle', wrap)?.addEventListener('change', function () {
    S.timerEnabled = this.checked;
    qs('#timer-input-wrap', wrap).style.display = this.checked ? '' : 'none';
  });
  qs('#timer-mins', wrap)?.addEventListener('input', function () {
    S.timerMinutes = Math.max(1, parseInt(this.value) || 1);
  });

  // Start
  qs('#btn-start-quiz', wrap).onclick = startQuiz;

  return wrap;
}

function getFilteredQuestions() {
  if (!S.fileData) return [];
  const qs = S.fileData.questions;
  if (S.selectedTopics.size === 0) return qs;
  return qs.filter(q => S.selectedTopics.has(q.topic));
}

// ── ═══════════════════════════════════
//    QUIZ
// ═══════════════════════════════════
function startQuiz() {
  const pool = getFilteredQuestions();
  if (!pool.length) { showToast('Nema pitanja za izabrane teme'); return; }

  S.questions = shuffle(pool).slice(0, S.questionCount);
  S.currentIdx = 0;
  S.answers = S.questions.map(() => new Set());
  S.quizStartTime = Date.now();
  S.timerLeft = S.timerEnabled ? S.timerMinutes * 60 : 0;

  if (S.timerHandle) clearInterval(S.timerHandle);

  go('quiz');

  if (S.timerEnabled) {
    S.timerHandle = setInterval(() => {
      S.timerLeft--;
      updateTimerDisplay();
      if (S.timerLeft <= 0) {
        clearInterval(S.timerHandle);
        showToast('⏱️ Vreme je isteklo!');
        finishQuiz();
      }
    }, 1000);
  }
}

function renderQuiz() {
  const q = S.questions[S.currentIdx];
  const isMulti = q.correct.length > 1;
  const sel = S.answers[S.currentIdx];
  const total = S.questions.length;
  const pct = Math.round((S.currentIdx / total) * 100);
  const isLast = S.currentIdx === total - 1;

  const wrap = mk('div', 'screen screen-quiz');
  wrap.innerHTML = `
    <div class="quiz-header">
      <div class="quiz-progress-text"><span>${S.currentIdx + 1}</span> / ${total}</div>
      <div class="progress-bar-wrap">
        <div class="progress-bar-fill" id="pbar" style="width:${pct}%"></div>
      </div>
      ${S.timerEnabled ? `<div class="quiz-timer${timerClass()}" id="quiz-timer">⏱ ${fmt(S.timerLeft)}</div>` : ''}
      <button class="btn btn-ghost btn-icon-only" id="btn-abandon" title="Odustani">✕</button>
    </div>

    <div class="quiz-body">
      <div class="question-card">
        <div class="question-meta">
          <span class="question-num">Pitanje ${S.currentIdx + 1}</span>
          ${q.topic ? `<span class="question-topic">${escHtml(q.topic)}</span>` : ''}
          ${isMulti ? `<span class="multi-badge">⬜ Više tačnih</span>` : ''}
        </div>
        <div class="question-text">${escHtml(q.question)}</div>
        ${q.questionImage ? `<img class="question-img" src="${q.questionImage}" alt="Slika pitanja">` : ''}
      </div>

      <div class="answers-list" id="answers-list">
        ${q.answers.map(a => `
          <div class="answer-option${isMulti ? ' checkbox' : ''}${sel.has(a.id) ? ' selected' : ''}"
               data-id="${a.id}">
            <div class="answer-indicator"></div>
            <span class="answer-label-id">${a.id.toUpperCase()}.</span>
            <div style="flex:1">
              <div class="answer-text">${escHtml(a.text)}</div>
              ${a.image ? `<img class="answer-img-thumb" src="${a.image}" alt="">` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="quiz-footer">
      <button class="btn btn-primary btn-next" id="btn-next"
        ${sel.size > 0 ? '' : 'disabled'}>
        ${isLast ? '🏁&nbsp; Završi Kviz' : 'Sledeće Pitanje &nbsp;→'}
      </button>
    </div>
  `;

  // Answer click
  qsa('.answer-option', wrap).forEach(opt => {
    opt.onclick = function () {
      const id = this.dataset.id;
      if (isMulti) {
        if (sel.has(id)) sel.delete(id);
        else sel.add(id);
      } else {
        sel.clear();
        sel.add(id);
      }
      // Re-render answers only
      rerenderAnswers(wrap, q, sel, isMulti);
      qs('#btn-next', wrap).disabled = sel.size === 0;
    };
  });

  // Next / Finish
  qs('#btn-next', wrap).onclick = () => {
    if (S.currentIdx < S.questions.length - 1) {
      S.currentIdx++;
      go('quiz');
    } else {
      finishQuiz();
    }
  };

  // Abandon
  qs('#btn-abandon', wrap).onclick = () => {
    showModal({
      icon: '🚫',
      title: 'Odustati od kviza?',
      msg: 'Napredak neće biti sačuvan ako odustaneš.',
      confirmText: 'Odustani',
      onConfirm: () => {
        clearInterval(S.timerHandle);
        go('home');
      }
    });
  };

  return wrap;
}

function rerenderAnswers(wrap, q, sel, isMulti) {
  const list = qs('#answers-list', wrap);
  q.answers.forEach(a => {
    const opt = qs(`[data-id="${a.id}"]`, list);
    if (!opt) return;
    opt.classList.toggle('selected', sel.has(a.id));
  });
}

function updateTimerDisplay() {
  const t = el('quiz-timer');
  if (!t) return;
  t.textContent = `⏱ ${fmt(S.timerLeft)}`;
  t.className = `quiz-timer${timerClass()}`;
}

function timerClass() {
  if (!S.timerEnabled) return '';
  if (S.timerLeft <= 30) return ' danger';
  if (S.timerLeft <= 120) return ' warning';
  return '';
}

// ── ═══════════════════════════════════
//    SCORING + FINISH
// ═══════════════════════════════════
function finishQuiz() {
  if (S.timerHandle) { clearInterval(S.timerHandle); S.timerHandle = null; }

  const elapsed = Math.round((Date.now() - S.quizStartTime) / 1000);
  const results = S.questions.map((q, i) => {
    const sel = S.answers[i];
    const correct = new Set(q.correct);
    const isCorrect = sel.size === correct.size && [...sel].every(x => correct.has(x));
    return { q, selected: [...sel], isCorrect };
  });

  const numCorrect = results.filter(r => r.isCorrect).length;
  const pct = Math.round((numCorrect / S.questions.length) * 100);

  S.session = {
    subject: S.fileData?.subject || S.fileData?.filename || 'Nepoznato',
    topics: S.selectedTopics.size ? [...S.selectedTopics] : ['Sve teme'],
    total: S.questions.length,
    correct: numCorrect,
    incorrect: S.questions.length - numCorrect,
    pct,
    elapsed,
    results,
  };

  // Save to server
  apiFetch('POST', '/api/history', S.session).catch(() => {});

  go('scoreboard');
}

// ── ═══════════════════════════════════
//    SCOREBOARD
// ═══════════════════════════════════
function renderScoreboard() {
  const { session: sess } = S;
  const color = scoreColor(sess.pct);
  const emoji = scoreEmoji(sess.pct);
  const circumference = 2 * Math.PI * 75;
  const offset = circumference * (1 - sess.pct / 100);

  const wrap = mk('div', 'screen screen-scoreboard');
  wrap.innerHTML = `
    <div class="scoreboard-header">
      <div style="font-size:2.2rem;margin-bottom:8px">${emoji}</div>
      <h2>${sess.pct >= 70 ? 'Odličan rezultat!' : sess.pct >= 40 ? 'Dobar pokušaj!' : 'Ima prostora za napredak'}</h2>
      <p class="scoreboard-subject">${escHtml(sess.subject)}</p>
    </div>

    <div class="score-circle-wrap">
      <svg class="score-svg" viewBox="0 0 170 170">
        <circle class="score-track" cx="85" cy="85" r="75"/>
        <circle class="score-fill ${color}" cx="85" cy="85" r="75"
          stroke-dasharray="${circumference}"
          stroke-dashoffset="${circumference}"
          id="score-arc"/>
      </svg>
      <div class="score-inner">
        <div class="score-pct ${color}" id="score-pct-text">0%</div>
        <div class="score-label">${sess.correct}/${sess.total}</div>
      </div>
    </div>

    <div class="stats-row">
      <div class="stat-pill correct" style="animation-delay:0.1s">✅ Tačno: ${sess.correct}</div>
      <div class="stat-pill incorrect" style="animation-delay:0.2s">❌ Netačno: ${sess.incorrect}</div>
      <div class="stat-pill time" style="animation-delay:0.3s">⏱ ${fmt(sess.elapsed)}</div>
    </div>

    <div class="review-title">Detaljan pregled</div>
    <div class="review-list" id="review-list">
      ${sess.results.map((r, i) => buildReviewCard(r, i)).join('')}
    </div>

    <div class="scoreboard-actions">
      <button class="btn btn-secondary" id="btn-sb-home">🏠 Početna</button>
      <button class="btn btn-primary" id="btn-sb-new">🚀 Novi Kviz</button>
    </div>
  `;

  qs('#btn-sb-home', wrap).onclick = () => go('home');
  qs('#btn-sb-new', wrap).onclick = loadSetup;

  // Animate circle + counter after paint
  setTimeout(() => {
    const arc = qs('#score-arc', wrap);
    const pctText = qs('#score-pct-text', wrap);
    if (arc) arc.style.strokeDashoffset = offset;

    let cur = 0;
    const step = Math.max(1, Math.round(sess.pct / 40));
    const iv = setInterval(() => {
      cur = Math.min(cur + step, sess.pct);
      if (pctText) pctText.textContent = cur + '%';
      if (cur >= sess.pct) clearInterval(iv);
    }, 30);
  }, 200);

  return wrap;
}

function buildReviewCard(r, i) {
  const correct = new Set(r.q.correct);
  const selected = new Set(r.selected);
  const cls = r.isCorrect ? 'correct-q' : 'wrong-q';
  const badge = r.isCorrect ? '✅' : '❌';
  const skipped = selected.size === 0;

  const answersHtml = r.q.answers.map(a => {
    const isCor = correct.has(a.id);
    const isSel = selected.has(a.id);
    let cls2 = 'ra-neutral';
    let icon = '○';
    if (isSel && isCor)  { cls2 = 'ra-correct'; icon = '✓'; }
    else if (isSel && !isCor) { cls2 = 'ra-wrong'; icon = '✗'; }
    else if (!isSel && isCor && !r.isCorrect) { cls2 = 'ra-missed'; icon = '→'; }
    return `<div class="review-answer ${cls2}">
      <span class="ra-icon">${icon}</span>
      <span class="ra-id">${a.id.toUpperCase()}.</span>
      <span class="ra-text">${escHtml(a.text)}${a.image ? `<br><img src="${a.image}" style="max-height:60px;margin-top:4px">` : ''}</span>
    </div>`;
  }).join('');

  const expHtml = r.q.explanation
    ? `<div class="review-explanation"><span>💡 Objašnjenje:</span> ${escHtml(r.q.explanation)}</div>`
    : '';
  const skippedHtml = skipped ? `<div class="review-skipped">— Pitanje preskočeno (vreme je isteklo)</div>` : '';

  return `
    <div class="review-card ${cls}" style="animation-delay:${i * 0.04}s">
      <div class="review-card-header">
        <span class="review-result-badge">${badge}</span>
        <div class="review-q-meta">
          <span class="review-q-num">Pitanje ${i + 1}${r.q.topic ? ` · ${escHtml(r.q.topic)}` : ''}</span>
          <span class="review-q-text">${escHtml(r.q.question)}</span>
          ${r.q.questionImage ? `<img class="review-q-img" src="${r.q.questionImage}" alt="">` : ''}
        </div>
      </div>
      <div class="review-answers">${skippedHtml}${answersHtml}</div>
      ${expHtml}
    </div>`;
}

// ── ═══════════════════════════════════
//    HISTORY
// ═══════════════════════════════════
function renderHistory() {
  const h = S.history;
  const totalSessions = h.length;
  const avgPct = totalSessions ? Math.round(h.reduce((s, x) => s + x.pct, 0) / totalSessions) : 0;
  const bestPct = totalSessions ? Math.max(...h.map(x => x.pct)) : 0;

  const wrap = mk('div', 'screen screen-history');
  wrap.innerHTML = `
    <div class="history-header">
      <button class="btn btn-ghost btn-icon-only" id="hist-back">←</button>
      <h2>Istorija Kvizova</h2>
    </div>

    ${totalSessions ? `
    <div class="history-stats">
      <div class="hstat"><span class="hstat-val">${totalSessions}</span><div class="hstat-lbl">Kvizova odigrano</div></div>
      <div class="hstat"><span class="hstat-val">${avgPct}%</span><div class="hstat-lbl">Prosečan rezultat</div></div>
      <div class="hstat"><span class="hstat-val">${bestPct}%</span><div class="hstat-lbl">Najbolji rezultat</div></div>
    </div>` : ''}

    <div class="history-list" id="history-list">
      ${totalSessions
        ? h.map((sess, i) => buildHistoryCard(sess, i)).join('')
        : `<div class="history-empty"><div>📭</div><p>Još nema odigranih kvizova.<br>Pokreni prvi kviz!</p></div>`
      }
    </div>
  `;

  qs('#hist-back', wrap).onclick = () => go('home');

  // Expand toggle
  qs('#history-list', wrap)?.addEventListener('click', e => {
    const header = e.target.closest('.history-card-main');
    const delBtn = e.target.closest('.btn-delete-hist');

    if (delBtn) {
      const card = delBtn.closest('.history-card');
      const id = Number(card.dataset.id);
      showModal({
        icon: '🗑️',
        title: 'Obriši sesiju?',
        msg: 'Ova sesija će biti trajno obrisana.',
        confirmText: 'Obriši',
        onConfirm: async () => {
          await apiFetch('DELETE', `/api/history/${id}`);
          S.history = S.history.filter(s => s.id !== id);
          go('history');
        }
      });
      return;
    }

    if (header) {
      header.closest('.history-card').classList.toggle('expanded');
    }
  });

  return wrap;
}

function buildHistoryCard(sess, i) {
  const color = scoreColor(sess.pct);
  const shortPct = sess.pct + '%';

  const detailRows = (sess.results || []).map((r, j) =>
    `<div class="hcd-row">
      <span class="hcd-status">${r.isCorrect ? '✅' : '❌'}</span>
      <span class="hcd-q">${j + 1}. ${escHtml(r.q?.question || '—')}</span>
    </div>`
  ).join('');

  return `
    <div class="history-card" data-id="${sess.id}" style="animation-delay:${i * 0.04}s">
      <div class="history-card-main">
        <div class="hc-score-badge ${color}">
          <div>${shortPct}</div>
          <div style="font-size:0.65rem;font-weight:500">${sess.correct}/${sess.total}</div>
        </div>
        <div class="hc-info">
          <div class="hc-subject">${escHtml(sess.subject)}</div>
          <div class="hc-meta">
            <span>📅 ${fmtDate(sess.timestamp)}</span>
            <span>⏱ ${fmt(sess.elapsed || 0)}</span>
            <span>📝 ${sess.total} pit.</span>
          </div>
        </div>
        <span class="hc-chevron">▼</span>
      </div>
      ${sess.results?.length ? `
      <div class="history-card-detail">
        <div class="hcd-inner">${detailRows}</div>
        <div class="hc-actions">
          <button class="btn btn-ghost btn-delete-hist" style="font-size:0.8rem;padding:6px 12px;color:var(--danger)">🗑 Obriši</button>
        </div>
      </div>` : ''}
    </div>`;
}

// ── DOM Helpers ───────────────────────────────────────────────
function mk(tag, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\n/g, '<br>');
}

// ── Init ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  render();
});
