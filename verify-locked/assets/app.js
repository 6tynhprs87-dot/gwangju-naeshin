/* 광주 내신·수능팀 — 동네별 순번제 사이트 공통 스크립트 */
(function () {
  'use strict';

  var html = document.documentElement;
  var BASE = html.getAttribute('data-base') || './';
  var PAGE = document.body.getAttribute('data-page') || '';
  var NBH_ID = document.body.getAttribute('data-neighborhood') || '';

  var cache = { data: null, state: null, loadedAt: 0 };
  var ui = { choice: null, dong: null, slotInput: '' };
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

  function summarize(nbhId, now) {
    var data = cache.data;
    var state = cache.state || {};
    var rules = data.rules || {};
    var nbh = data.neighborhoods[nbhId];
    var st = (state.neighborhoods || {})[nbhId] || {};
    var queue = Array.isArray(st.queue) ? st.queue : [];
    var tutors = data.tutors || {};

    var fallbackId = null;
    for (var i = 0; i < queue.length; i++) {
      var q = tutors[queue[i]];
      if (q && q.verified) { fallbackId = queue[i]; break; }
    }
    if (!fallbackId && queue.length) fallbackId = queue[0];

    var tutorId = st.currentTutorId || fallbackId;
    var tutor = tutorId ? (tutors[tutorId] || null) : null;

    var required = Number(rules.requiredMatches) || 3;
    var days = Number(rules.exposureDays) || 3;
    var matchCount = Math.max(0, Math.min(required, Number(st.matchCount) || 0));

    var exposedAt = parseTime(st.exposedAt);
    var endAt = isNaN(exposedAt) ? null : exposedAt + days * 86400000;
    var rawStatus = st.status || 'open';
    var lockedSlot = (typeof st.lockedSlot === 'string' && st.lockedSlot.trim()) ? st.lockedSlot.trim() : null;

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
    if (code === 'matched' && st.hostChosenAt) {
      var chosen = parseTime(st.hostChosenAt);
      if (!isNaN(chosen)) hostDeadline = chosen + 24 * 3600000;
    }

    var queuePos = queue.indexOf(tutorId);
    var turn = queuePos >= 0 ? queuePos + 1 : 1;

    return {
      nbh: nbh,
      st: st,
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
      hostDong: st.hostDong || null,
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

  function choiceHTML(num, titleHtml) {
    var pressed = ui.choice === num ? 'true' : 'false';
    var plain = String(titleHtml).replace(/<[^>]*>/g, '');
    return '<button type="button" class="choice choice-' + num + '" data-choice="' + num + '" aria-pressed="' + pressed + '" aria-label="' + esc(numCircle(num) + ' ' + plain) + '">' +
      '<span class="choice-num" aria-hidden="true">' + num + '</span>' +
      '<span class="choice-title">' + titleHtml + '</span>' +
      '</button>';
  }

  /* ---------- neighborhood page ---------- */

  function renderNeighborhood() {
    var data = cache.data;
    if (!data) return;
    var nbh = data.neighborhoods[NBH_ID];
    if (!nbh) return;
    var now = Date.now();
    var s = summarize(NBH_ID, now);
    var rules = data.rules || {};

    lastKey = s.code + '|' + s.day + '|' + s.tutorId + '|' + s.matchCount + '|' + s.hostDong + '|' + (s.hostDeadline || '') + '|' + (s.lockedSlot || '');

    /* header */
    var kicker = $('#nbhKicker');
    if (kicker) kicker.textContent = nbh.district + ' · ' + nbh.name;
    var crumb = $('#crumbNbh');
    if (crumb) crumb.textContent = nbh.fullName;
    var title = $('#nbhTitle');
    if (title) {
      title.textContent = (nbh.mode === 'online' ? '화상 수업 ' : nbh.name + ' ') + '이번 순번 선생님';
    }

    /* status strip */
    var panel = $('#statusPanel');
    if (panel) {
      panel.className = 'status-strip';
      var htmlStr = '';
      var barPct = s.code === 'open' ? s.elapsedPct : 100;
      var barStart = s.endAt !== null ? (s.endAt - s.days * 86400000) : null;
      var bar = '<div class="status-bar" aria-hidden="true"><span class="status-fill"' +
        (s.code === 'open' && barStart !== null && s.endAt !== null
          ? ' data-fill-start="' + barStart + '" data-fill-end="' + s.endAt + '"'
          : '') +
        ' style="width:' + barPct.toFixed(1) + '%"></span></div>';

      if (s.code === 'open') {
        htmlStr += '<div class="status-line">' +
          '<span class="status-item">노출 ' + s.days + '일 중 <strong>' + s.day + '일째</strong></span>' +
          '<span class="status-dot" aria-hidden="true">·</span>' +
          '<span class="status-item">모집 <strong>' + s.matchCount + '/' + s.required + '명</strong></span>';
        if (s.remainingMs !== null) {
          htmlStr += '<span class="status-dot" aria-hidden="true">·</span>' +
            '<span class="status-item status-time" data-end-ms="' + s.endAt + '" data-time-prefix="남은 시간 ">남은 시간 ' +
            formatRemaining(s.remainingMs) + '</span>';
        }
        htmlStr += '</div>' + bar;
      } else if (s.code === 'matched') {
        panel.className = 'status-strip is-matched';
        htmlStr += '<div class="status-line">' +
          '<span class="status-item">이번 순번 <strong>수업 확정</strong></span>' +
          '<span class="status-dot" aria-hidden="true">·</span>' +
          '<span class="status-item">모집 <strong>' + s.required + '/' + s.required + '명</strong></span></div>';
        if (s.hostDong) {
          htmlStr += '<div class="status-sub">수업 장소: ' + esc(nbh.district) + ' ' + esc(s.hostDong) + ' (동 단위 공개)</div>';
          if (s.hostDeadline) {
            if (now < s.hostDeadline) {
              htmlStr += '<div class="status-sub status-time" data-end-ms="' + s.hostDeadline + '" data-time-prefix="장소 공개 후 24시간 · 위약금 없는 취소 가능 시간 " data-time-suffix=" 남음">장소 공개 후 24시간 · 위약금 없는 취소 가능 시간 ' +
                formatRemaining(s.hostDeadline - now) + ' 남음</div>';
            } else {
              htmlStr += '<div class="status-sub">장소 공개 후 24시간이 지났어요.</div>';
            }
          }
        } else {
          htmlStr += '<div class="status-sub">③ ‘꼭 우리 집에서’를 누른 분 중 가장 먼저 누른 분이 수업 장소를 정해요. 장소는 동 단위까지만 공개돼요.</div>';
        }
        htmlStr += bar;
      } else if (s.code === 'expired') {
        panel.className = 'status-strip is-idle';
        htmlStr += '<div class="status-line"><span class="status-item"><strong>3일 모집 기간이 끝났어요.</strong> 다음 순번 선생님으로 넘어가는 중이에요.</span></div>';
        htmlStr += '<div class="status-sub">3일 안에 3명이 모이지 않으면 이번 순번 선생님은 다음 기회로 밀려요.</div>';
        htmlStr += bar;
      } else if (s.code === 'locked') {
        panel.className = 'status-strip is-idle';
        htmlStr += '<div class="status-line"><span class="status-item">이번 순번 선생님은 서류 확인 중이에요.</span></div>';
        htmlStr += '<div class="status-sub">서류 확인이 끝나면 카드가 공개돼요. 확인된 선생님만 노출합니다.</div>';
      } else if (s.code === 'paused') {
        panel.className = 'status-strip is-idle';
        htmlStr += '<div class="status-line"><span class="status-item">이 동네는 잠시 모집을 쉬고 있어요.</span></div>';
      } else if (s.code === 'closed') {
        panel.className = 'status-strip is-idle';
        htmlStr += '<div class="status-line"><span class="status-item">이 동네는 다음 순번을 준비 중이에요.</span></div>';
      } else {
        panel.className = 'status-strip is-idle';
        htmlStr += '<div class="status-line"><span class="status-item">이 동네는 지금 다음 순번 선생님을 준비 중이에요.</span></div>';
      }
      panel.innerHTML = htmlStr;
    }

    /* locked slot banner */
    var banner = $('#lockedBanner');
    if (banner) {
      if (s.lockedSlot) {
        banner.hidden = false;
        banner.innerHTML = '<span class="locked-kicker">현재 모집 기준</span>' +
          '<strong class="locked-value">' + esc(s.lockedSlot) + '</strong>' +
          '<p class="locked-note">이 학년·과목·시간에 맞으시는 분만 신청해 주세요.</p>';
      } else {
        banner.hidden = true;
        banner.innerHTML = '';
      }
    }

    /* tutor card */
    var slot = $('#tutorSlot');
    if (slot) {
      if (s.code === 'open' || s.code === 'matched' || s.code === 'expired') {
        slot.innerHTML = tutorCardHTML(s.tutor, {
          tag: NBH_TAG[NBH_ID] || String(NBH_ID).toUpperCase(),
          turn: s.turn,
          state: s.code
        });
      } else if (s.code === 'locked') {
        slot.innerHTML = '<div class="slot-card"><h2>서류 확인 중인 선생님</h2>' +
          '<p>서류 확인(재학증명서·학생증·합격증·개인과외 신고)이 끝나면 카드가 공개돼요.</p></div>';
      } else if (s.code === 'paused') {
        slot.innerHTML = '<div class="slot-card"><h2>잠시 쉬는 중</h2><p>이 동네는 다음 순번을 준비하고 있어요. 조금 뒤에 다시 확인해 주세요.</p></div>';
      } else {
        slot.innerHTML = '<div class="slot-card"><h2>다음 선생님 준비 중</h2><p>이 동네의 다음 순번 선생님이 곧 올라와요. 다른 동네도 함께 보고 계세요.</p></div>';
      }
    }

    /* actions */
    var action = $('#actionSlot');
    if (action) {
      if (s.code === 'open') {
        var offline = nbh.mode !== 'online';
        var c1title = '이 선생님 필요 없음';
        var c2titleHTML = offline
          ? '이 선생님 필요함 · 우리 집은 아니어도 됨'
          : esc('이 선생님은 필요해요 · 화상 수업으로 들을래요');
        var c3titleHTML = offline
          ? '이 선생님 필요함 · 꼭 우리 집에서 <span class="choice-accent">(최초 1회 +10,000원)</span>'
          : esc('이 선생님은 필요하고, 우리 집에서 대면으로도 하고 싶어요');

        var htmlAct = '<h2 class="action-title">어떻게 진행할까요?</h2>' +
          '<p class="action-note">※ 첫 번째 신청자 기준으로 학년·과목·시간이 정해집니다.</p>' +
          '<div class="choices" role="group" aria-label="이 선생님 선택">' +
            choiceHTML(1, esc(c1title)) +
            choiceHTML(2, c2titleHTML) +
            choiceHTML(3, c3titleHTML) +
          '</div>' +
          '<div id="composeSlot"></div>';
        action.innerHTML = htmlAct;
        $$('.choice', action).forEach(function (btn) {
          btn.addEventListener('click', function () {
            ui.choice = Number(btn.getAttribute('data-choice'));
            renderNeighborhood();
          });
        });
        renderCompose(s, nbh, rules, now);
      } else if (s.code === 'matched') {
        var info = '';
        if (s.hostDong) {
          info = '<h2 class="action-title">수업 장소가 정해졌어요</h2>' +
            '<p class="action-sub">' + esc(nbh.district) + ' ' + esc(s.hostDong) + ' (동 단위 공개) · 장소가 공개된 뒤 24시간 안에는 너무 멀다는 이유로 위약금 없이 취소할 수 있어요. 빈자리는 다시 모집해요.</p>';
        } else {
          info = '<h2 class="action-title">3명이 모여 수업이 확정됐어요</h2>' +
            '<p class="action-sub">③ ‘꼭 우리 집에서’를 누른 분 중 가장 먼저 누른 분이 수업 장소를 정해요. 장소는 동 단위까지만 공개되며, 공개 후 24시간 안에는 거리 사유로 위약금 없이 취소할 수 있어요.</p>';
        }
        action.innerHTML = info;
      } else if (s.code === 'expired') {
        action.innerHTML = '<h2 class="action-title">이번 순번은 마감됐어요</h2>' +
          '<p class="action-sub">3일 안에 3명이 모이지 않아 다음 기회로 넘어가요. 곧 다음 선생님이 올라와요.</p>';
      } else {
        action.innerHTML = '';
      }
    }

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

  function composeSlotLine(s, choice) {
    if (s.lockedSlot) return '기준: ' + s.lockedSlot;
    if ((choice === 2 || choice === 3) && canEnterSlot(s)) {
      var typed = String(ui.slotInput || '').trim();
      if (typed) return '희망 조건: ' + typed;
    }
    return '';
  }

  function updateComposeMessage(s, nbh, rules) {
    var slot = $('#composeSlot');
    if (!slot || !ui.choice) return;
    var preview = $('#msgPreview', slot);
    var link = $('#smsLink', slot);
    var now = Date.now();
    var message = buildMessage(ui.choice, nbh, s.tutor, ui.dong, now, composeSlotLine(s, ui.choice));
    if (preview) preview.textContent = message;
    if (link) link.href = smsHref(rules.ownerPhone || '01086078685', message);
  }

  function renderCompose(s, nbh, rules, now) {
    var slot = $('#composeSlot');
    if (!slot || !ui.choice) return;
    var tutor = s.tutor;
    var dongs = nbh.dongOptions || [];

    if (ui.choice === 3 && dongs.length && !ui.dong) ui.dong = dongs[0];
    if (ui.dong && dongs.indexOf(ui.dong) === -1) ui.dong = dongs[0] || null;

    var slotBlock = '';
    if (s.lockedSlot) {
      slotBlock = '<div class="locked-ref" id="lockedRef">' +
        '<span class="locked-ref-label">모집 기준:</span> ' +
        '<strong class="locked-ref-value">' + esc(s.lockedSlot) + '</strong>' +
      '</div>';
    } else if (canEnterSlot(s) && (ui.choice === 2 || ui.choice === 3)) {
      slotBlock = '<label class="field-label" for="slotInput">희망 학년·과목·요일/시간 (첫 신청자 기준)</label>' +
        '<input class="slot-input" id="slotInput" type="text" maxlength="60" autocomplete="off" placeholder="예: 고1 내신 수학 · 화·목 저녁 7시" value="' + esc(ui.slotInput || '') + '">' +
        '<p class="field-hint">적어 주시면 같은 조건으로 2·3번 분을 모아요.</p>';
    }

    var dongBlock = '';
    if (ui.choice === 3 && dongs.length) {
      var opts = dongs.map(function (d) {
        return '<option value="' + esc(d) + '"' + (d === ui.dong ? ' selected' : '') + '>' + esc(nbh.district + ' ' + d) + '</option>';
      }).join('');
      dongBlock = '<label class="field-label" for="dongSelect">우리 집이 있는 동 (동 단위까지만 공개돼요)</label>' +
        '<select class="dong-select" id="dongSelect">' + opts + '</select>';
    }

    var message = buildMessage(ui.choice, nbh, tutor, ui.dong, now, composeSlotLine(s, ui.choice));
    var href = smsHref(rules.ownerPhone || '01086078685', message);

    slot.innerHTML = '<div class="compose">' +
      '<div class="compose-title">문자 보내기 전에 확인해 주세요</div>' +
      '<p class="compose-help">아래 내용 그대로 광주 내신·수능팀 운영 폰(' + esc(rules.ownerPhonePretty || '010-8607-8685') + ')으로 문자가 가요. 번호를 바꾸지 말고 그대로 전송해 주세요.</p>' +
      slotBlock +
      dongBlock +
      '<div class="msg-preview" id="msgPreview">' + esc(message) + '</div>' +
      '<div class="compose-actions">' +
        '<a class="btn-send" id="smsLink" href="' + esc(href) + '">문자 앱으로 보내기</a>' +
        '<button type="button" class="btn-copy" id="copyBtn">문구 복사</button>' +
      '</div>' +
      '<p class="compose-foot">휴대폰에서는 문자 앱이 바로 열려요. PC에서는 [문구 복사]를 누른 뒤 ' + esc(rules.ownerPhonePretty || '010-8607-8685') + '로 문자를 보내 주세요. 선택을 바꾸려면 위 버튼을 다시 눌러 주세요.</p>' +
    '</div>';

    var input = $('#slotInput', slot);
    if (input) {
      input.addEventListener('input', function () {
        ui.slotInput = input.value;
        updateComposeMessage(s, nbh, rules);
      });
    }

    var select = $('#dongSelect', slot);
    if (select) {
      select.addEventListener('change', function () {
        ui.dong = select.value;
        renderNeighborhood();
      });
    }

    var copyBtn = $('#copyBtn', slot);
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = $('#msgPreview', slot).textContent;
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
      var s = summarize(id, now);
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
      var s = summarize(NBH_ID, now);
      var key = s.code + '|' + s.day + '|' + s.tutorId + '|' + s.matchCount + '|' + s.hostDong + '|' + (s.hostDeadline || '') + '|' + (s.lockedSlot || '');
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
    var panel = $('#statusPanel');
    if (panel) {
      panel.className = 'status-strip is-idle';
      panel.innerHTML = '<div class="status-line"><span class="status-item">지금 상태를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</span></div>';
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
