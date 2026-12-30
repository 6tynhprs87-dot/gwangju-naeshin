/* 광주 내신·수능팀 — 동네별 순번제 사이트 공통 스크립트 */
(function () {
  'use strict';

  var html = document.documentElement;
  var BASE = html.getAttribute('data-base') || './';
  var PAGE = document.body.getAttribute('data-page') || '';
  var NBH_ID = document.body.getAttribute('data-neighborhood') || '';

  var cache = { data: null, state: null, loadedAt: 0 };
  var ui = { slide: 0, bySlide: {} };
  var lastKey = '';

  var NBH_TAG = {
    bongsun: 'BONGSEON',
    hakdong: 'HAKDONG',
    ilgok: 'ILGOK',
    online: 'ONLINE'
  };

  /* ---------- helpers ---------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parseTime(value) {
    if (!value) return NaN;
    var t = Date.parse(value);
    return isNaN(t) ? NaN : t;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function formatRemaining(ms) {
    if (ms <= 0) return '0분';
    var totalMin = Math.floor(ms / 60000);
    var d = Math.floor(totalMin / 1440);
    var h = Math.floor((totalMin % 1440) / 60);
    var m = totalMin % 60;
    if (d > 0) return d + '일 ' + h + '시간';
    if (h > 0) return h + '시간 ' + m + '분';
    return Math.max(1, m) + '분';
  }

  function formatStamp(ms) {
    var d = new Date(ms);
    return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function toast(message) {
    var el = $('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------- data ---------- */

  function loadAll() {
    var bust = '?v=' + Date.now();
    return Promise.all([
      fetch(BASE + 'data/tutors.json' + bust, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('tutors ' + r.status);
        return r.json();
      }),
      fetch(BASE + 'data/state.json' + bust, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('state ' + r.status);
        return r.json();
      })
    ]).then(function (res) {
      cache.data = res[0];
      cache.state = res[1];
      cache.loadedAt = Date.now();
      return cache;
    });
  }

  /* ---------- status derivation ---------- */

  /*
   * 동네 하나의 슬라이드 목록(최대 2개)을 만든다.
   * state.json에 slots 배열이 있으면 그것을 쓰고,
   * 없으면 예전 단일 필드(currentTutorId 등)를 슬롯 1개로 읽는다.
   */
  function getSlides(nbhId, now) {
    var data = cache.data;
    if (!data) return [];
    var state = cache.state || {};
    var tutors = data.tutors || {};
    var nbh = data.neighborhoods[nbhId];
    if (!nbh) return [];
    var st = (state.neighborhoods || {})[nbhId] || {};
    var queue = Array.isArray(st.queue) ? st.queue : [];

    var fallbackId = null;
    for (var i = 0; i < queue.length; i++) {
      var q = tutors[queue[i]];
      if (q && q.verified) { fallbackId = queue[i]; break; }
    }
    if (!fallbackId && queue.length) fallbackId = queue[0];

    var raw;
    if (Array.isArray(st.slots) && st.slots.length) {
      raw = st.slots.slice(0, 2);
    } else {
      raw = [{
        tutorId: st.currentTutorId || fallbackId,
        exposedAt: st.exposedAt,
        matchCount: st.matchCount,
        status: st.status,
        hostDong: st.hostDong,
        hostChosenAt: st.hostChosenAt,
        lockedSlot: st.lockedSlot
      }];
    }

    var slides = [];
    for (var j = 0; j < raw.length; j++) {
      slides.push(summarizeSlot(nbhId, raw[j], j, queue, tutors, fallbackId, now));
    }
    return slides;
  }

  function summarizeSlot(nbhId, slot, index, queue, tutors, fallbackId, now) {
    var data = cache.data;
    var rules = data.rules || {};
    var nbh = data.neighborhoods[nbhId];
    slot = slot || {};

    var tutorId = slot.tutorId || fallbackId || queue[0] || null;
    var tutor = tutorId ? (tutors[tutorId] || null) : null;

    var required = Number(rules.requiredMatches) || 3;
    var days = Number(rules.exposureDays) || 3;
    var matchCount = Math.max(0, Math.min(required, Number(slot.matchCount) || 0));

    var exposedAt = parseTime(slot.exposedAt);
    var endAt = isNaN(exposedAt) ? null : exposedAt + days * 86400000;
    var rawStatus = slot.status || 'open';
    var lockedSlot = (typeof slot.lockedSlot === 'string' && slot.lockedSlot.trim()) ? slot.lockedSlot.trim() : null;

    var code;
    if (rawStatus === 'paused') code = 'paused';
    else if (rawStatus === 'closed') code = 'closed';
    else if (!tutor) code = 'empty';
    else if (!tutor.verified) code = 'locked';
    else if (rawStatus === 'matched' || matchCount >= required) code = 'matched';
    else if (endAt !== null && now >= endAt) code = 'expired';
    else code = 'open';

    var day = null;
    var remainingMs = null;
    var elapsedPct = 0;
    if (endAt !== null && !isNaN(exposedAt) && endAt > exposedAt) {
      elapsedPct = Math.max(0, Math.min(100, ((now - exposedAt) / (endAt - exposedAt)) * 100));
    }
    if ((code === 'open' || code === 'expired') && endAt !== null && !isNaN(exposedAt)) {
      day = Math.min(days, Math.max(1, Math.floor((now - exposedAt) / 86400000) + 1));
      remainingMs = Math.max(0, endAt - now);
    }

    var hostDeadline = null;
    if (code === 'matched' && slot.hostChosenAt) {
      var chosen = parseTime(slot.hostChosenAt);
      if (!isNaN(chosen)) hostDeadline = chosen + 24 * 3600000;
    }

    var queuePos = queue.indexOf(tutorId);
    var turn = queuePos >= 0 ? queuePos + 1 : (index + 1);

    return {
      index: index,
      nbh: nbh,
      slot: slot,
      tutor: tutor,
      tutorId: tutorId,
      code: code,
      day: day,
      days: days,
      remainingMs: remainingMs,
      endAt: endAt,
      elapsedPct: elapsedPct,
      turn: turn,
      matchCount: matchCount,
      required: required,
      hostDong: slot.hostDong || null,
      hostDeadline: hostDeadline,
      rawStatus: rawStatus,
      lockedSlot: lockedSlot
    };
  }

  /* ---------- shared bits ---------- */

  function lockIcon() {
    return '<svg class="lock-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="5" y="11" width="14" height="9" rx="2"></rect>' +
      '<path d="M8 11V8a4 4 0 0 1 8 0v3"></path>' +
      '</svg>';
  }

  function verifiedBadge(tutor) {
    if (tutor && tutor.verified) {
      return '<span class="tutor-badge">서류 검증 완료</span>';
    }
    return '<span class="tutor-badge is-pending">서류 확인 중</span>';
  }

  function tutorCardHTML(tutor, opts) {
    opts = opts || {};
    var turnNo = Number(opts.turn) > 0 ? Number(opts.turn) : 1;
    var tagText = (opts.tag || '') + ' · TURN ' + pad2(turnNo);

    var subjectText = (tutor.subjects || []).join(' · ');

    var priceLines = ((tutor.price && tutor.price.lines) || []).map(function (line) {
      return '<span class="fact-line">' + esc(line) + '</span>';
    }).join('');
    var priceNote = (tutor.price && tutor.price.note)
      ? '<span class="fact-note">' + esc(tutor.price.note) + '</span>'
      : '';

    var areaRow = tutor.areaNote
      ? '<div class="fact"><dt>지역</dt><dd>' + esc(tutor.areaNote) + '</dd></div>'
      : '';

    var stateClass = opts.state === 'expired' ? ' is-expired' : '';

    return '' +
      '<article class="tutor-card' + stateClass + '">' +
        '<div class="tutor-card-top">' +
          '<span class="tutor-tag">' + esc(tagText) + '</span>' +
          verifiedBadge(tutor) +
        '</div>' +
        '<h2 class="tutor-headline">' + esc(tutor.headline) + '</h2>' +
        '<div class="tutor-divider" aria-hidden="true"></div>' +
        '<dl class="facts">' +
          (subjectText ? '<div class="fact"><dt>과목</dt><dd>' + esc(subjectText) + '</dd></div>' : '') +
          '<div class="fact"><dt>일정</dt><dd>' + esc(tutor.availability || '협의 가능') + '</dd></div>' +
          (tutor.career ? '<div class="fact"><dt>경력</dt><dd>' + esc(tutor.career) + '</dd></div>' : '') +
          areaRow +
          '<div class="fact"><dt>수업료</dt><dd>' + priceLines + priceNote + '</dd></div>' +
        '</dl>' +
        '<p class="tutor-lock">' + lockIcon() + ' 실명·연락처는 매칭 확정 시에만 공개됩니다.</p>' +
      '</article>';
  }

  function choiceHTML(num, titleHtml, su) {
    var pressed = su && su.choice === num ? 'true' : 'false';
    var plain = String(titleHtml).replace(/<[^>]*>/g, '');
    return '<button type="button" class="choice choice-' + num + '" data-choice="' + num + '" aria-pressed="' + pressed + '" aria-label="' + esc(numCircle(num) + ' ' + plain) + '">' +
      '<span class="choice-num" aria-hidden="true">' + num + '</span>' +
      '<span class="choice-title">' + titleHtml + '</span>' +
      '</button>';
  }

  /* ---------- per-slide pieces ---------- */

  function slideUI(s) {
    var key = s.tutorId ? String(s.tutorId) : ('slot' + s.index);
    if (!ui.bySlide[key]) ui.bySlide[key] = { choice: null, dong: null, slotInput: '' };
    return ui.bySlide[key];
  }

  function statusStripHTML(s, nbh, now) {
    var cls = 'status-strip';
    var h = '';
    var barPct = s.code === 'open' ? s.elapsedPct : 100;
    var barStart = s.endAt !== null ? (s.endAt - s.days * 86400000) : null;
    var bar = '<div class="status-bar" aria-hidden="true"><span class="status-fill"' +
      (s.code === 'open' && barStart !== null && s.endAt !== null
        ? ' data-fill-start="' + barStart + '" data-fill-end="' + s.endAt + '"'
        : '') +
      ' style="width:' + barPct.toFixed(1) + '%"></span></div>';

    if (s.code === 'open') {
      h += '<div class="status-line">' +
        '<span class="status-item">노출 ' + s.days + '일 중 <strong>' + s.day + '일째</strong></span>' +
        '<span class="status-dot" aria-hidden="true">·</span>' +
        '<span class="status-item">모집 <strong>' + s.matchCount + '/' + s.required + '명</strong></span>';
      if (s.remainingMs !== null) {
        h += '<span class="status-dot" aria-hidden="true">·</span>' +
          '<span class="status-item status-time" data-end-ms="' + s.endAt + '" data-time-prefix="남은 시간 ">남은 시간 ' +
          formatRemaining(s.remainingMs) + '</span>';
      }
      h += '</div>' + bar;
    } else if (s.code === 'matched') {
      cls = 'status-strip is-matched';
      h += '<div class="status-line">' +
        '<span class="status-item">이번 순번 <strong>수업 확정</strong></span>' +
        '<span class="status-dot" aria-hidden="true">·</span>' +
        '<span class="status-item">모집 <strong>' + s.required + '/' + s.required + '명</strong></span></div>';
      if (s.hostDong) {
        h += '<div class="status-sub">수업 장소: ' + esc(nbh.district) + ' ' + esc(s.hostDong) + ' (동 단위 공개)</div>';
        if (s.hostDeadline) {
          if (now < s.hostDeadline) {
            h += '<div class="status-sub status-time" data-end-ms="' + s.hostDeadline + '" data-time-prefix="장소 공개 후 24시간 · 위약금 없는 취소 가능 시간 " data-time-suffix=" 남음">장소 공개 후 24시간 · 위약금 없는 취소 가능 시간 ' +
              formatRemaining(s.hostDeadline - now) + ' 남음</div>';
          } else {
            h += '<div class="status-sub">장소 공개 후 24시간이 지났어요.</div>';
          }
        }
      } else {
        h += '<div class="status-sub">③ ‘꼭 우리 집에서’를 누른 분 중 가장 먼저 누른 분이 수업 장소를 정해요. 장소는 동 단위까지만 공개돼요.</div>';
      }
      h += bar;
    } else if (s.code === 'expired') {
      cls = 'status-strip is-idle';
      h += '<div class="status-line"><span class="status-item"><strong>3일 모집 기간이 끝났어요.</strong> 다음 순번 선생님으로 넘어가는 중이에요.</span></div>';
      h += '<div class="status-sub">3일 안에 3명이 모이지 않으면 이번 순번 선생님은 다음 기회로 밀려요.</div>';
      h += bar;
    } else if (s.code === 'locked') {
      cls = 'status-strip is-idle';
      h += '<div class="status-line"><span class="status-item">이번 순번 선생님은 서류 확인 중이에요.</span></div>';
      h += '<div class="status-sub">서류 확인이 끝나면 카드가 공개돼요. 확인된 선생님만 노출합니다.</div>';
    } else if (s.code === 'paused') {
      cls = 'status-strip is-idle';
      h += '<div class="status-line"><span class="status-item">이 동네는 잠시 모집을 쉬고 있어요.</span></div>';
    } else if (s.code === 'closed') {
      cls = 'status-strip is-idle';
      h += '<div class="status-line"><span class="status-item">이 동네는 다음 순번을 준비 중이에요.</span></div>';
    } else {
      cls = 'status-strip is-idle';
      h += '<div class="status-line"><span class="status-item">이 동네는 지금 다음 순번 선생님을 준비 중이에요.</span></div>';
    }

    return { cls: cls, html: h };
  }

  function tutorSlotHTML(s) {
    if (s.code === 'open' || s.code === 'matched' || s.code === 'expired') {
      return tutorCardHTML(s.tutor, {
        tag: NBH_TAG[NBH_ID] || String(NBH_ID).toUpperCase(),
        turn: s.turn,
        state: s.code
      });
    }
    if (s.code === 'locked') {
      return '<div class="slot-card"><h2>서류 확인 중인 선생님</h2>' +
        '<p>서류 확인(재학증명서·학생증·합격증·개인과외 신고)이 끝나면 카드가 공개돼요.</p></div>';
    }
    if (s.code === 'paused') {
      return '<div class="slot-card"><h2>잠시 쉬는 중</h2><p>이 동네는 다음 순번을 준비하고 있어요. 조금 뒤에 다시 확인해 주세요.</p></div>';
    }
    return '<div class="slot-card"><h2>다음 선생님 준비 중</h2><p>이 동네의 다음 순번 선생님이 곧 올라와요. 다른 동네도 함께 보고 계세요.</p></div>';
  }

  function actionInnerHTML(s, nbh, su) {
    if (s.code === 'open') {
      var offline = nbh.mode !== 'online';
      var c1title = '이 선생님 필요 없음';
      var c2titleHTML = offline
        ? '이 선생님 필요함 · 우리 집은 아니어도 됨'
        : esc('이 선생님은 필요해요 · 화상 수업으로 들을래요');
      var c3titleHTML = offline
        ? '이 선생님 필요함 · 꼭 우리 집에서 <span class="choice-accent">(최초 1회 +10,000원)</span>'
        : esc('이 선생님은 필요하고, 우리 집에서 대면으로도 하고 싶어요');

      return '<p class="action-target">' + esc(s.tutor.headline) + '</p>' +
        '<h2 class="action-title">어떻게 진행할까요?</h2>' +
        '<p class="action-note">※ 첫 번째 신청자 기준으로 학년·과목·시간이 정해집니다.</p>' +
        '<div class="choices" role="group" aria-label="' + esc(s.tutor.headline) + ' 선택">' +
          choiceHTML(1, esc(c1title), su) +
          choiceHTML(2, c2titleHTML, su) +
          choiceHTML(3, c3titleHTML, su) +
        '</div>' +
        '<div class="compose-slot" data-compose-slot></div>';
    }
    if (s.code === 'matched') {
      var info = '';
      if (s.hostDong) {
        info = '<h2 class="action-title">수업 장소가 정해졌어요</h2>' +
          '<p class="action-sub">' + esc(nbh.district) + ' ' + esc(s.hostDong) + ' (동 단위 공개) · 장소가 공개된 뒤 24시간 안에는 너무 멀다는 이유로 위약금 없이 취소할 수 있어요. 빈자리는 다시 모집해요.</p>';
      } else {
        info = '<h2 class="action-title">3명이 모여 수업이 확정됐어요</h2>' +
          '<p class="action-sub">③ ‘꼭 우리 집에서’를 누른 분 중 가장 먼저 누른 분이 수업 장소를 정해요. 장소는 동 단위까지만 공개되며, 공개 후 24시간 안에는 거리 사유로 위약금 없이 취소할 수 있어요.</p>';
      }
      return info;
    }
    if (s.code === 'expired') {
      return '<h2 class="action-title">이번 순번은 마감됐어요</h2>' +
        '<p class="action-sub">3일 안에 3명이 모이지 않아 다음 기회로 넘어가요. 곧 다음 선생님이 올라와요.</p>';
    }
    return '';
  }

  function buildSlideHTML(s, nbh, now, index, total) {
    var su = slideUI(s);
    var st = statusStripHTML(s, nbh, now);
    var banner = '';
    if (s.lockedSlot) {
      banner = '<section class="locked-banner" aria-live="polite">' +
        '<span class="locked-kicker">현재 모집 기준</span>' +
        '<strong class="locked-value">' + esc(s.lockedSlot) + '</strong>' +
        '<p class="locked-note">이 학년·과목·시간에 맞으시는 분만 신청해 주세요.</p>' +
        '</section>';
    }

    return '<section class="carousel-slide" data-slide-index="' + index + '" role="group" aria-roledescription="slide" aria-label="' + (index + 1) + ' / ' + total + '번째 선생님">' +
      '<section class="' + st.cls + '" aria-live="polite">' + st.html + '</section>' +
      banner +
      '<div class="tutor-slot">' + tutorSlotHTML(s) + '</div>' +
      '<div class="action-slot" data-action>' + actionInnerHTML(s, nbh, su) + '</div>' +
      '</section>';
  }

  /* ---------- carousel ---------- */

  function applySlideState(root, animate) {
    root = root || $('#carousel');
    if (!root) return;
    var track = $('[data-carousel-track]', root);
    if (!track) return;

    if (!animate) {
      track.style.transition = 'none';
      track.style.transform = 'translateX(' + (-ui.slide * 100) + '%)';
      void track.offsetWidth;
      track.style.transition = '';
    } else {
      track.style.transition = '';
      track.style.transform = 'translateX(' + (-ui.slide * 100) + '%)';
    }

    var pos = $('[data-slide-pos]', root);
    if (pos) pos.textContent = (ui.slide + 1) + '번째';
    var cur = $('[data-slide-cur]', root);
    if (cur) cur.textContent = String(ui.slide + 1);

    $$('[data-carousel-dot]', root).forEach(function (dot) {
      var active = Number(dot.getAttribute('data-carousel-dot')) === ui.slide;
      dot.classList.toggle('is-active', active);
      if (active) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });

    $$('.carousel-slide', root).forEach(function (el, i) {
      var active = i === ui.slide;
      el.setAttribute('aria-hidden', active ? 'false' : 'true');
      if ('inert' in el) el.inert = !active;
    });
  }

  function goToSlide(next) {
    var root = $('#carousel');
    if (!root) return;
    var count = $$('.carousel-slide', root).length;
    if (count <= 1) return;
    ui.slide = ((next % count) + count) % count;
    applySlideState(root, true);
  }

  function bindCarousel(root, slideCount) {
    $$('[data-carousel-dir]', root).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var dir = Number(btn.getAttribute('data-carousel-dir'));
        goToSlide(ui.slide + dir);
      });
    });

    $$('[data-carousel-dot]', root).forEach(function (dot) {
      dot.addEventListener('click', function () {
        goToSlide(Number(dot.getAttribute('data-carousel-dot')));
      });
    });

    var vp = $('[data-carousel-viewport]', root);
    if (!vp || slideCount <= 1) return;

    var sx = 0, sy = 0, lock = null, active = false;
    vp.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { active = false; return; }
      active = true;
      lock = null;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });

    vp.addEventListener('touchmove', function (e) {
      if (!active || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - sx;
      var dy = e.touches[0].clientY - sy;
      if (lock === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (lock === 'x' && e.cancelable) e.preventDefault();
    }, { passive: false });

    vp.addEventListener('touchend', function (e) {
      if (!active) return;
      active = false;
      if (lock !== 'x') { lock = null; return; }
      lock = null;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - sx;
      if (Math.abs(dx) >= 40) goToSlide(ui.slide + (dx < 0 ? 1 : -1));
    }, { passive: true });

    vp.addEventListener('touchcancel', function () { active = false; lock = null; }, { passive: true });
  }

  /* ---------- neighborhood page ---------- */

  function renderNeighborhood() {
    var data = cache.data;
    if (!data) return;
    var nbh = data.neighborhoods[NBH_ID];
    if (!nbh) return;
    var now = Date.now();
    var rules = data.rules || {};
    var slides = getSlides(NBH_ID, now);
    var total = slides.length;

    if (ui.slide >= total) ui.slide = 0;
    if (ui.slide < 0) ui.slide = total ? total - 1 : 0;

    lastKey = slides.map(function (s) {
      return [s.code, s.day, s.tutorId, s.matchCount, s.hostDong || '', s.hostDeadline || '', s.lockedSlot || ''].join(',');
    }).join('~');

    /* header */
    var kicker = $('#nbhKicker');
    if (kicker) kicker.textContent = nbh.district + ' · ' + nbh.name;
    var crumb = $('#crumbNbh');
    if (crumb) crumb.textContent = nbh.fullName;
    var title = $('#nbhTitle');
    if (title) {
      title.textContent = (nbh.mode === 'online' ? '화상 수업 ' : nbh.name + ' ') + '이번 순번 선생님';
    }

    var root = $('#carousel');
    if (!root) return;

    var head = '';
    if (total > 1) {
      head = '<div class="carousel-head">' +
        '<span class="carousel-step">이번 순번 선생님 <strong>' + total + '명</strong> 중 <strong data-slide-pos>' + (ui.slide + 1) + '번째</strong></span>' +
      '</div>';
    }

    var slidesHTML = slides.map(function (s, i) {
      return buildSlideHTML(s, nbh, now, i, total);
    }).join('');

    var controls = '';
    if (total > 1) {
      var dots = slides.map(function (s, i) {
        return '<button type="button" class="carousel-dot' + (i === ui.slide ? ' is-active' : '') + '" data-carousel-dot="' + i + '" aria-label="' + (i + 1) + '번째 선생님 보기"' + (i === ui.slide ? ' aria-current="true"' : '') + '></button>';
      }).join('');
      controls = '<nav class="carousel-controls" aria-label="선생님 카드 넘기기">' +
        '<button type="button" class="carousel-arrow" data-carousel-dir="-1" aria-label="이전 선생님">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg>' +
        '</button>' +
        '<div class="carousel-center">' +
          '<div class="carousel-counter" aria-hidden="true"><strong data-slide-cur>' + (ui.slide + 1) + '</strong><span class="carousel-sep">/</span><span>' + total + '</span></div>' +
          '<div class="carousel-dots" aria-label="선생님 카드 위치">' + dots + '</div>' +
        '</div>' +
        '<button type="button" class="carousel-arrow" data-carousel-dir="1" aria-label="다음 선생님">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"></path></svg>' +
        '</button>' +
      '</nav>' +
      '<p class="carousel-hint">← 화살표를 누르거나 옆으로 밀어서 다음 선생님 보기 →</p>';
    }

    root.className = 'carousel' + (total <= 1 ? ' is-single' : '');
    root.innerHTML = head +
      '<div class="carousel-viewport" data-carousel-viewport>' +
        '<div class="carousel-track" data-carousel-track>' + slidesHTML + '</div>' +
      '</div>' +
      controls;

    applySlideState(root, false);
    bindCarousel(root, total);

    /* choices + compose (per slide) */
    $$('.carousel-slide', root).forEach(function (slideEl, i) {
      var s = slides[i];
      if (!s) return;
      var su = slideUI(s);
      var actionEl = $('[data-action]', slideEl);
      if (actionEl) {
        $$('.choice', actionEl).forEach(function (btn) {
          btn.addEventListener('click', function () {
            su.choice = Number(btn.getAttribute('data-choice'));
            renderNeighborhood();
          });
        });
      }
      if (s.code === 'open' && su.choice) {
        renderCompose(s, nbh, rules, now, su, slideEl);
      }
    });

    /* other neighborhoods */
    var other = $('#otherLinks');
    if (other && !other.getAttribute('data-done')) {
      var links = '';
      Object.keys(data.neighborhoods).forEach(function (id) {
        if (id === NBH_ID) return;
        var n = data.neighborhoods[id];
        links += '<a class="other-link" href="' + esc(BASE + n.path) + '">' + esc(n.district + ' ' + n.name) + ' →</a>';
      });
      other.innerHTML = links;
      other.setAttribute('data-done', '1');
    }
  }

  function buildMessage(choice, nbh, tutor, dong, now, slotLine) {
    var line1 = '[광주 내신·수능팀] ' + nbh.name + ' ' + numCircle(choice) + '번 선택';
    var line2 = '선생님: ' + tutor.headline + ' (이번 순번)';
    var line3;
    if (choice === 1) {
      line3 = '선택: 이 선생님 필요 없음';
    } else if (choice === 2) {
      line3 = nbh.mode === 'online'
        ? '선택: 이 선생님 필요함 · 화상 수업'
        : '선택: 이 선생님 필요함 · 우리 집일 필요는 없음';
    } else {
      if (nbh.mode === 'online') {
        line3 = '선택: 이 선생님 필요함 · 우리 집에서 대면 희망 (협의)';
      } else {
        line3 = '선택: 이 선생님 필요함 · 꼭 우리 집에서 (' + nbh.district + ' ' + (dong || (nbh.dongOptions || [])[0] || '') + ')';
      }
    }
    var line4 = '시각: ' + formatStamp(now);
    var lines = [line1, line2, line3];
    if (slotLine) lines.push(slotLine);
    lines.push(line4);
    return lines.join('\n');
  }

  function numCircle(n) {
    return n === 1 ? '①' : n === 2 ? '②' : '③';
  }

  function smsHref(phone, message) {
    var ua = navigator.userAgent || '';
    var apple = /iPhone|iPad|iPod|Macintosh|Mac OS X/.test(ua);
    return 'sms:' + phone + (apple ? '&body=' : '?body=') + encodeURIComponent(message);
  }

  function canEnterSlot(s) {
    return !s.lockedSlot && s.rawStatus === 'open' && s.code === 'open' && s.matchCount === 0;
  }

  function composeSlotLine(s, choice, su) {
    if (s.lockedSlot) return '기준: ' + s.lockedSlot;
    if ((choice === 2 || choice === 3) && canEnterSlot(s)) {
      var typed = String((su && su.slotInput) || '').trim();
      if (typed) return '희망 조건: ' + typed;
    }
    return '';
  }

  function updateComposeMessage(s, nbh, rules, su, slideEl) {
    var slot = $('[data-compose-slot]', slideEl);
    if (!slot || !su.choice) return;
    var preview = $('[data-msg-preview]', slot);
    var link = $('[data-sms-link]', slot);
    var now = Date.now();
    var message = buildMessage(su.choice, nbh, s.tutor, su.dong, now, composeSlotLine(s, su.choice, su));
    if (preview) preview.textContent = message;
    if (link) link.href = smsHref(rules.ownerPhone || '01086078685', message);
  }

  function renderCompose(s, nbh, rules, now, su, slideEl) {
    var slot = $('[data-compose-slot]', slideEl);
    if (!slot || !su.choice) return;
    var tutor = s.tutor;
    var dongs = nbh.dongOptions || [];
    var uid = 's' + s.index;

    if (su.choice === 3 && dongs.length && !su.dong) su.dong = dongs[0];
    if (su.dong && dongs.indexOf(su.dong) === -1) su.dong = dongs[0] || null;

    var slotBlock = '';
    if (s.lockedSlot) {
      slotBlock = '<div class="locked-ref">' +
        '<span class="locked-ref-label">모집 기준:</span> ' +
        '<strong class="locked-ref-value">' + esc(s.lockedSlot) + '</strong>' +
      '</div>';
    } else if (canEnterSlot(s) && (su.choice === 2 || su.choice === 3)) {
      slotBlock = '<label class="field-label" for="slotInput-' + uid + '">희망 학년·과목·요일/시간 (첫 신청자 기준)</label>' +
        '<input class="slot-input" id="slotInput-' + uid + '" data-slot-input type="text" maxlength="60" autocomplete="off" placeholder="예: 고1 내신 수학 · 화·목 저녁 7시" value="' + esc(su.slotInput || '') + '">' +
        '<p class="field-hint">적어 주시면 같은 조건으로 2·3번 분을 모아요.</p>';
    }

    var dongBlock = '';
    if (su.choice === 3 && dongs.length) {
      var opts = dongs.map(function (d) {
        return '<option value="' + esc(d) + '"' + (d === su.dong ? ' selected' : '') + '>' + esc(nbh.district + ' ' + d) + '</option>';
      }).join('');
      dongBlock = '<label class="field-label" for="dongSelect-' + uid + '">우리 집이 있는 동 (동 단위까지만 공개돼요)</label>' +
        '<select class="dong-select" id="dongSelect-' + uid + '" data-dong-select>' + opts + '</select>';
    }

    var message = buildMessage(su.choice, nbh, tutor, su.dong, now, composeSlotLine(s, su.choice, su));
    var href = smsHref(rules.ownerPhone || '01086078685', message);

    slot.innerHTML = '<div class="compose">' +
      '<div class="compose-title">문자 보내기 전에 확인해 주세요</div>' +
      '<p class="compose-help">아래 내용 그대로 광주 내신·수능팀 운영 폰(' + esc(rules.ownerPhonePretty || '010-8607-8685') + ')으로 문자가 가요. 번호를 바꾸지 말고 그대로 전송해 주세요.</p>' +
      slotBlock +
      dongBlock +
      '<div class="msg-preview" data-msg-preview>' + esc(message) + '</div>' +
      '<div class="compose-actions">' +
        '<a class="btn-send" data-sms-link href="' + esc(href) + '">문자 앱으로 보내기</a>' +
        '<button type="button" class="btn-copy" data-copy-btn>문구 복사</button>' +
      '</div>' +
      '<p class="compose-foot">휴대폰에서는 문자 앱이 바로 열려요. PC에서는 [문구 복사]를 누른 뒤 ' + esc(rules.ownerPhonePretty || '010-8607-8685') + '로 문자를 보내 주세요. 선택을 바꾸려면 위 버튼을 다시 눌러 주세요.</p>' +
    '</div>';

    var input = $('[data-slot-input]', slot);
    if (input) {
      input.addEventListener('input', function () {
        su.slotInput = input.value;
        updateComposeMessage(s, nbh, rules, su, slideEl);
      });
    }

    var select = $('[data-dong-select]', slot);
    if (select) {
      select.addEventListener('change', function () {
        su.dong = select.value;
        renderNeighborhood();
      });
    }

    var copyBtn = $('[data-copy-btn]', slot);
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = $('[data-msg-preview]', slot).textContent;
        copyText(text).then(function (ok) {
          toast(ok ? '문구를 복사했어요. 문자 앱에 붙여넣어 주세요.' : '복사가 안 됐어요. 문구를 길게 눌러 복사해 주세요.');
        });
      });
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  /* ---------- home page ---------- */

  function renderHome() {
    var data = cache.data;
    if (!data) return;
    var now = Date.now();
    $$('.nb-card').forEach(function (card) {
      var id = card.getAttribute('data-nb');
      if (!id || !data.neighborhoods[id]) return;
      var slides = getSlides(id, now);
      if (!slides.length) return;

      var s = slides[0];
      var openCount = 0;
      slides.forEach(function (x) { if (x.code === 'open') openCount++; });
      if (openCount > 0 && s.code !== 'open') {
        for (var k = 0; k < slides.length; k++) {
          if (slides[k].code === 'open') { s = slides[k]; break; }
        }
      }

      var stateEl = $('[data-state]', card);
      var badgeEl = $('[data-badge]', card);
      var badgeText = $('[data-badge-text]', card);
      if (!stateEl || !badgeEl || !badgeText) return;

      var stateText = '이번 순번 공개 중';
      var badge = '모집 중 · ' + s.matchCount + '/' + s.required;
      var muted = false;

      if (s.code === 'open') {
        stateText = '이번 순번 공개 중';
        badge = '모집 중 · ' + s.matchCount + '/' + s.required;
      } else if (s.code === 'matched') {
        stateText = '수업 확정';
        badge = '모집 완료 · ' + s.required + '/' + s.required;
      } else if (s.code === 'expired') {
        stateText = '기간 종료';
        badge = '모집 마감';
        muted = true;
      } else if (s.code === 'locked') {
        stateText = '서류 확인 중';
        badge = '서류 확인 중';
        muted = true;
      } else if (s.code === 'paused') {
        stateText = '잠시 쉬는 중';
        badge = '모집 일시 중지';
        muted = true;
      } else {
        stateText = '다음 순번 준비 중';
        badge = '모집 준비 중';
        muted = true;
      }

      stateEl.textContent = stateText;
      badgeText.textContent = badge;
      badgeEl.className = 'nb-badge' + (muted ? ' is-muted' : '');

      var openEl = $('[data-open]', card);
      if (openEl) {
        if (openCount >= 2) {
          openEl.textContent = openCount + '명 오픈';
          openEl.hidden = false;
        } else {
          openEl.textContent = '';
          openEl.hidden = true;
        }
      }

      var lockedEl = $('[data-locked]', card);
      if (lockedEl) {
        if (s.lockedSlot) {
          lockedEl.textContent = '기준: ' + s.lockedSlot;
          lockedEl.hidden = false;
        } else {
          lockedEl.textContent = '';
          lockedEl.hidden = true;
        }
      }
    });
  }

  /* ---------- boot ---------- */

  function tick() {
    if (!cache.data) return;
    var now = Date.now();
    if (PAGE === 'home') {
      renderHome();
      return;
    }
    if (PAGE === 'neighborhood') {
      var slides = getSlides(NBH_ID, now);
      var key = slides.map(function (s) {
        return [s.code, s.day, s.tutorId, s.matchCount, s.hostDong || '', s.hostDeadline || '', s.lockedSlot || ''].join(',');
      }).join('~');
      if (key !== lastKey) {
        renderNeighborhood();
        return;
      }
      $$('[data-end-ms]').forEach(function (el) {
        var end = Number(el.getAttribute('data-end-ms'));
        var prefix = el.getAttribute('data-time-prefix') || '';
        var suffix = el.getAttribute('data-time-suffix') || '';
        if (!isNaN(end)) {
          var ms = end - now;
          el.textContent = ms > 0 ? prefix + formatRemaining(ms) + suffix : prefix.trim() + ' 종료';
        }
      });
      $$('.status-fill[data-fill-start]').forEach(function (el) {
        var start = Number(el.getAttribute('data-fill-start'));
        var end = Number(el.getAttribute('data-fill-end'));
        if (!isNaN(start) && !isNaN(end) && end > start) {
          var pct = Math.max(0, Math.min(100, ((now - start) / (end - start)) * 100));
          el.style.width = pct.toFixed(1) + '%';
        }
      });
    }
  }

  function showError() {
    var root = $('#carousel');
    if (root) {
      root.innerHTML = '<section class="status-strip is-idle" id="statusPanel">' +
        '<div class="status-line"><span class="status-item">지금 상태를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</span></div></section>';
    } else {
      var panel = $('#statusPanel');
      if (panel) {
        panel.className = 'status-strip is-idle';
        panel.innerHTML = '<div class="status-line"><span class="status-item">지금 상태를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</span></div>';
      }
    }
    $$('[data-state]').forEach(function (el) {
      el.textContent = '상태를 불러오지 못했어요';
    });
  }

  function boot() {
    loadAll().then(function () {
      if (PAGE === 'home') renderHome();
      if (PAGE === 'neighborhood') renderNeighborhood();
      setInterval(tick, 20000);
    }).catch(function (err) {
      showError();
      if (window.console && console.warn) console.warn('load failed', err);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
