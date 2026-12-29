/* 광주 내신·수능팀 — 동네별 순번제 사이트 공통 스크립트 */
(function () {
  'use strict';

  var html = document.documentElement;
  var BASE = html.getAttribute('data-base') || './';
  var PAGE = document.body.getAttribute('data-page') || '';
  var NBH_ID = document.body.getAttribute('data-neighborhood') || '';

  var cache = { data: null, state: null, loadedAt: 0 };
  var ui = { choice: null, dong: null };
  var lastKey = '';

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

    var code;
    if (rawStatus === 'paused') code = 'paused';
    else if (rawStatus === 'closed') code = 'closed';
    else if (rawStatus === 'matched' || matchCount >= required) code = 'matched';
    else if (!tutor) code = 'empty';
    else if (!tutor.verified) code = 'locked';
    else if (endAt !== null && now >= endAt) code = 'expired';
    else code = 'open';

    var day = null;
    var remainingMs = null;
    if ((code === 'open' || code === 'expired') && endAt !== null && !isNaN(exposedAt)) {
      day = Math.min(days, Math.max(1, Math.floor((now - exposedAt) / 86400000) + 1));
      remainingMs = Math.max(0, endAt - now);
    }

    var hostDeadline = null;
    if (code === 'matched' && st.hostChosenAt) {
      var chosen = parseTime(st.hostChosenAt);
      if (!isNaN(chosen)) hostDeadline = chosen + 24 * 3600000;
    }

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
      matchCount: matchCount,
      required: required,
      hostDong: st.hostDong || null,
      hostDeadline: hostDeadline
    };
  }

  function dotsHTML(count, required) {
    var out = '';
    for (var i = 0; i < required; i++) {
      out += '<span class="dot' + (i < count ? ' filled' : '') + '"></span>';
    }
    return out;
  }

  /* ---------- shared bits ---------- */

  function verifiedBadge(tutor) {
    if (tutor && tutor.verified) {
      return '<span class="pill pill-verified">✓ 서류 확인 완료</span>';
    }
    return '';
  }

  function tutorCardHTML(tutor, topRightText) {
    var chips = (tutor.subjects || []).map(function (s) {
      return '<span class="chip">' + esc(s) + '</span>';
    }).join('');

    var formatLine = esc(tutor.format || '');
    if (tutor.areaNote) formatLine += (formatLine ? ' · ' : '') + esc(tutor.areaNote);

    var priceLines = ((tutor.price && tutor.price.lines) || []).map(function (line) {
      return '<li>' + esc(line) + '</li>';
    }).join('');

    var schoolLine = esc(tutor.school || '');
    if (tutor.status) schoolLine += (schoolLine ? ' · ' : '') + esc(tutor.status);

    return '' +
      '<article class="tutor-card">' +
        '<div class="tutor-top">' +
          verifiedBadge(tutor) +
          (topRightText ? '<span class="tutor-order">' + esc(topRightText) + '</span>' : '') +
        '</div>' +
        '<div class="tutor-body">' +
          '<h2 class="tutor-headline">' + esc(tutor.headline) + '</h2>' +
          '<p class="tutor-subline">' + esc(tutor.format || '') + (tutor.areaNote ? ' · ' + esc(tutor.areaNote) : '') + '</p>' +
          '<dl class="facts">' +
            '<div class="fact"><dt>소속·학적</dt><dd>' + schoolLine + '</dd></div>' +
            '<div class="fact"><dt>과목</dt><dd><span class="chips">' + chips + '</span></dd></div>' +
            '<div class="fact"><dt>수업 방식</dt><dd>' + formatLine + '</dd></div>' +
            '<div class="fact"><dt>가능 시간</dt><dd>' + esc(tutor.availability || '협의 가능') + '</dd></div>' +
          '</dl>' +
          '<div class="career-box"><span class="fact-k">경력·소개</span>' + esc(tutor.career || '') + '</div>' +
          '<div class="price-box">' +
            '<h3>시간당 수업료</h3>' +
            '<ul class="price-lines">' + priceLines + '</ul>' +
            (tutor.price && tutor.price.note ? '<p class="price-note">' + esc(tutor.price.note) + '</p>' : '') +
          '</div>' +
        '</div>' +
      '</article>';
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

    lastKey = s.code + '|' + s.day + '|' + s.tutorId + '|' + s.matchCount + '|' + s.hostDong + '|' + (s.hostDeadline || '');

    /* header */
    var kicker = $('#nbhKicker');
    if (kicker) kicker.textContent = nbh.district + ' · ' + nbh.name;
    var crumb = $('#crumbNbh');
    if (crumb) crumb.textContent = nbh.fullName;
    var title = $('#nbhTitle');
    if (title) {
      title.textContent = (nbh.mode === 'online' ? '화상 수업 ' : nbh.name + ' ') + '이번 순번 선생님';
    }

    /* status panel */
    var panel = $('#statusPanel');
    if (panel) {
      panel.className = 'status-panel';
      var htmlStr = '';
      if (s.code === 'open') {
        htmlStr += '<div class="status-main"><span class="status-label">노출 ' + s.days + '일 중</span>' +
          '<strong class="status-day">' + s.day + '일째</strong></div>';
        htmlStr += '<div class="status-progress"><span class="dots" aria-hidden="true">' + dotsHTML(s.matchCount, s.required) + '</span>' +
          '<span>' + s.required + '명 중 ' + s.matchCount + '명 모집 중</span></div>';
        if (s.remainingMs !== null) {
          htmlStr += '<div class="status-time" data-end-ms="' + s.endAt + '" data-time-prefix="남은 시간 ">남은 시간 ' +
            formatRemaining(s.remainingMs) + '</div>';
        }
      } else if (s.code === 'matched') {
        panel.className = 'status-panel is-matched';
        htmlStr += '<div class="status-main"><span class="status-label">' + s.required + '명 모집 완료</span>' +
          '<strong class="status-day">수업 확정</strong></div>';
        htmlStr += '<div class="status-progress"><span class="dots" aria-hidden="true">' + dotsHTML(s.required, s.required) + '</span>' +
          '<span>' + s.required + '명 모집 완료</span></div>';
        if (s.hostDong) {
          htmlStr += '<div class="status-sub">수업 장소: ' + esc(nbh.district) + ' ' + esc(s.hostDong) + ' (동 단위 공개)</div>';
          if (s.hostDeadline) {
            if (now < s.hostDeadline) {
              htmlStr += '<div class="status-sub" data-end-ms="' + s.hostDeadline + '" data-time-prefix="장소 공개 후 24시간 · 위약금 없는 취소 가능 시간 ">장소 공개 후 24시간 · 위약금 없는 취소 가능 시간 ' +
                formatRemaining(s.hostDeadline - now) + ' 남음</div>';
            } else {
              htmlStr += '<div class="status-sub">장소 공개 후 24시간이 지났어요.</div>';
            }
          }
        } else {
          htmlStr += '<div class="status-sub">③ ‘꼭 우리 집에서’를 누른 분 중 가장 먼저 누른 분이 수업 장소를 정해요. 장소는 동 단위까지만 공개돼요.</div>';
        }
      } else if (s.code === 'expired') {
        panel.className = 'status-panel is-idle';
        htmlStr += '<div class="status-line">3일 모집 기간이 끝났어요. 다음 순번 선생님으로 넘어가는 중이에요.</div>';
        htmlStr += '<div class="status-sub">3일 안에 3명이 모이지 않으면 이번 순번 선생님은 다음 기회로 밀려요.</div>';
      } else if (s.code === 'locked') {
        panel.className = 'status-panel is-idle';
        htmlStr += '<div class="status-line">이번 순번 선생님은 서류 확인 중이에요.</div>';
        htmlStr += '<div class="status-sub">서류 확인이 끝나면 카드가 공개돼요. 확인된 선생님만 노출합니다.</div>';
      } else if (s.code === 'paused') {
        panel.className = 'status-panel is-idle';
        htmlStr += '<div class="status-line">이 동네는 잠시 모집을 쉬고 있어요.</div>';
      } else if (s.code === 'closed') {
        panel.className = 'status-panel is-idle';
        htmlStr += '<div class="status-line">이 동네는 다음 순번을 준비 중이에요.</div>';
      } else {
        panel.className = 'status-panel is-idle';
        htmlStr += '<div class="status-line">이 동네는 지금 다음 순번 선생님을 준비 중이에요.</div>';
      }
      panel.innerHTML = htmlStr;
    }

    /* tutor card */
    var slot = $('#tutorSlot');
    if (slot) {
      if (s.code === 'open' || s.code === 'matched' || s.code === 'expired') {
        var right = s.code === 'open' ? ('이번 순번 · 노출 ' + s.day + '일째')
          : (s.code === 'matched' ? '이번 순번 · 수업 확정' : '이번 순번 · 기간 종료');
        slot.innerHTML = tutorCardHTML(s.tutor, right);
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
        var c2title = offline
          ? '이 선생님은 필요해요 · 꼭 우리 집에서 할 필요는 없어요'
          : '이 선생님은 필요해요 · 화상 수업으로 들을래요';
        var c2desc = offline
          ? '수업 장소는 조정할 수 있어요'
          : '지역 상관없이 화상으로 수업해요';
        var c3title = offline
          ? '이 선생님은 필요하고, 꼭 우리 집에서 하고 싶어요'
          : '이 선생님은 필요하고, 우리 집에서 대면으로도 하고 싶어요';
        var c3desc = offline
          ? '③을 먼저 누른 분의 집이 수업 장소가 돼요 · 집 위치는 동 단위까지만 공개'
          : '대면 가능 여부는 선생님과 협의해요';

        var htmlAct = '<h2 class="action-title">이 선생님, 어떠세요?</h2>' +
          '<p class="action-sub">버튼을 누르면 선택한 내용이 문자로 정리돼요. 문자 앱이 열리면 그대로 보내 주세요.</p>' +
          '<div class="choices" role="group" aria-label="이 선생님 선택">' +
            choiceHTML(1, '이 선생님은 필요 없어요', '우리 아이에게 지금 맞는 선생님이 아니에요') +
            choiceHTML(2, c2title, c2desc) +
            choiceHTML(3, c3title, c3desc) +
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

  function choiceHTML(num, title, desc) {
    var pressed = ui.choice === num ? 'true' : 'false';
    return '<button type="button" class="choice" data-choice="' + num + '" aria-pressed="' + pressed + '">' +
      '<span class="choice-num" aria-hidden="true">' + num + '</span>' +
      '<span class="choice-text"><span class="choice-title">' + esc(title) + '</span>' +
      '<span class="choice-desc">' + esc(desc) + '</span></span>' +
      '</button>';
  }

  function buildMessage(choice, nbh, tutor, dong, now) {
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
    return [line1, line2, line3, line4].join('\n');
  }

  function numCircle(n) {
    return n === 1 ? '①' : n === 2 ? '②' : '③';
  }

  function smsHref(phone, message) {
    var ua = navigator.userAgent || '';
    var apple = /iPhone|iPad|iPod|Macintosh|Mac OS X/.test(ua);
    return 'sms:' + phone + (apple ? '&body=' : '?body=') + encodeURIComponent(message);
  }

  function renderCompose(s, nbh, rules, now) {
    var slot = $('#composeSlot');
    if (!slot || !ui.choice) return;
    var tutor = s.tutor;
    var dongs = nbh.dongOptions || [];

    if (ui.choice === 3 && dongs.length && !ui.dong) ui.dong = dongs[0];
    if (ui.dong && dongs.indexOf(ui.dong) === -1) ui.dong = dongs[0] || null;

    var dongBlock = '';
    if (ui.choice === 3 && dongs.length) {
      var opts = dongs.map(function (d) {
        return '<option value="' + esc(d) + '"' + (d === ui.dong ? ' selected' : '') + '>' + esc(nbh.district + ' ' + d) + '</option>';
      }).join('');
      dongBlock = '<label class="field-label" for="dongSelect">우리 집이 있는 동 (동 단위까지만 공개돼요)</label>' +
        '<select class="dong-select" id="dongSelect">' + opts + '</select>';
    }

    var message = buildMessage(ui.choice, nbh, tutor, ui.dong, now);
    var href = smsHref(rules.ownerPhone || '01086078685', message);

    slot.innerHTML = '<div class="compose">' +
      '<div class="compose-title">문자 보내기 전에 확인해 주세요</div>' +
      '<p class="compose-help">아래 내용 그대로 광주 내신·수능팀 운영 폰(' + esc(rules.ownerPhonePretty || '010-8607-8685') + ')으로 문자가 가요. 번호를 바꾸지 말고 그대로 전송해 주세요.</p>' +
      dongBlock +
      '<div class="msg-preview" id="msgPreview">' + esc(message) + '</div>' +
      '<div class="compose-actions">' +
        '<a class="btn-send" id="smsLink" href="' + esc(href) + '">문자 앱으로 보내기</a>' +
        '<button type="button" class="btn-copy" id="copyBtn">문구 복사</button>' +
      '</div>' +
      '<p class="compose-foot">휴대폰에서는 문자 앱이 바로 열려요. PC에서는 [문구 복사]를 누른 뒤 ' + esc(rules.ownerPhonePretty || '010-8607-8685') + '로 문자를 보내 주세요. 선택을 바꾸려면 위 버튼을 다시 눌러 주세요.</p>' +
    '</div>';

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
    var cards = $$('.nb-card');
    cards.forEach(function (card) {
      var id = card.getAttribute('data-nb');
      if (!id || !data.neighborhoods[id]) return;
      var s = summarize(id, now);
      var live = $('[data-live]', card);
      var pill = $('[data-pill]', card);
      if (!live || !pill) return;

      var pillClass = 'pill pill-idle';
      var pillText = '준비 중';
      var tutorLine = '다음 순번 선생님 준비 중';
      var metaLine = '';

      if (s.code === 'open') {
        pillClass = 'pill pill-open';
        pillText = '노출 중 · ' + s.day + '일째';
        tutorLine = s.tutor.headline;
        metaLine = s.required + '명 중 ' + s.matchCount + '명 모집 중' +
          (s.remainingMs !== null ? ' · ' + formatRemaining(s.remainingMs) + ' 남음' : '');
      } else if (s.code === 'matched') {
        pillClass = 'pill pill-matched';
        pillText = '수업 확정';
        tutorLine = s.tutor ? s.tutor.headline : '이번 순번 마감';
        metaLine = s.hostDong
          ? ('수업 장소: ' + s.nbh.district + ' ' + s.hostDong + ' (동 단위 공개)')
          : (s.required + '명 모집 완료 · 장소 정하는 중');
      } else if (s.code === 'expired') {
        pillText = '기간 종료 · 다음 순번 준비';
        tutorLine = '3일 모집이 끝났어요';
        metaLine = '곧 다음 순번 선생님이 올라와요';
      } else if (s.code === 'locked') {
        pillText = '서류 확인 중';
        tutorLine = '서류 확인 중인 선생님';
        metaLine = '확인이 끝나면 카드가 공개돼요';
      } else if (s.code === 'paused') {
        pillText = '잠시 쉬는 중';
        tutorLine = '다음 순번 준비 중';
      } else if (s.code === 'closed' || s.code === 'empty') {
        pillText = '다음 순번 준비 중';
        tutorLine = '다음 순번 선생님 준비 중';
      }

      pill.className = pillClass;
      pill.textContent = pillText;
      live.innerHTML = '<div class="nb-tutor">' + esc(tutorLine) + '</div>' +
        (metaLine ? '<div class="nb-meta">' + esc(metaLine) + '</div>' : '');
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
      var key = s.code + '|' + s.day + '|' + s.tutorId + '|' + s.matchCount + '|' + s.hostDong + '|' + (s.hostDeadline || '');
      if (key !== lastKey) {
        renderNeighborhood();
        return;
      }
      $$('[data-end-ms]').forEach(function (el) {
        var end = Number(el.getAttribute('data-end-ms'));
        var prefix = el.getAttribute('data-time-prefix') || '';
        if (!isNaN(end)) {
          var ms = end - now;
          el.textContent = ms > 0 ? prefix + formatRemaining(ms) : prefix.trim() + ' 종료';
        }
      });
    }
  }

  function showError() {
    var panel = $('#statusPanel') || $('#homeError');
    if (panel) {
      panel.className = 'status-panel is-idle';
      panel.innerHTML = '<div class="status-line">지금 상태를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</div>';
    }
    $$('[data-live]').forEach(function (el) {
      el.innerHTML = '<div class="nb-meta">상태를 불러오지 못했어요</div>';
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
