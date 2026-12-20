"use strict";

/* 팟캐스트 기록 — 읽기 전용 프런트엔드.
   데이터는 config.js의 DATA_URL(Apps Script) + "?sheet=episodes"에서
   [{ date, title, summary, link, show }] 배열로 받아온다.
   기록 추가/수정/삭제는 Google Sheets에서 한다. */

const CATEGORIES = [
  { id: "all", label: "전체" },
  { id: "deepdive", label: "딥다이브" },
  { id: "us", label: "미국 시장" },
  { id: "aitech", label: "AI&Tech" },
];

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/* 요약 속 구성 라벨 — 볼드로 분리해 보여준다. 긴 라벨부터 매칭한다. */
const SUMMARY_LABELS = [
  "2부 겹친 이슈",
  "2부 추가 이슈",
  "1부 심층",
  "겹친 이슈",
  "추가 이슈",
  "심층 이슈",
  "실적·기업",
  "실적 기업",
  "산업·테마",
  "산업 테마",
  "매크로",
  "1부",
  "2부",
];

const state = {
  episodes: [],
  activeFilter: "all",
  query: "",
  loaded: false,
};

const els = {
  totalCount: document.getElementById("total-count"),
  searchInput: document.getElementById("search-input"),
  filterChips: document.getElementById("filter-chips"),
  searchResultCount: document.getElementById("search-result-count"),
  hero: document.getElementById("hero"),
  recordList: document.getElementById("record-list"),
  statusMessage: document.getElementById("status-message"),
};

/* ---------- 유틸 ---------- */

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function classifyShow(show) {
  const s = String(show || "").toLowerCase();
  if (s.includes("딥다이브") || s.includes("deep")) return "deepdive";
  if (s.includes("미국")) return "us";
  if (s.includes("ai&tech") || s.includes("ai와 테크") || s.includes("aitech")) return "aitech";
  if (s.includes("한국경제") || s.includes("hankyung")) return "hankyung";
  return "other";
}

function categoryLabel(id) {
  const found = CATEGORIES.find((c) => c.id === id);
  return found ? found.label : "그 외";
}

/* "2026-12-19", "2026.12.19", "2026년 12월 19일", ISO 문자열 등을 파싱한다. */
function parseDate(raw) {
  const text = String(raw || "").trim();
  const match = text.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day, weekday: date.getDay(), time: date.getTime() };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

/* 검색용 일자 표기 후보들 (부분일치 대상) */
function dateSearchTexts(episode) {
  const texts = [episode.date];
  const p = episode.parsed;
  if (p) {
    texts.push(
      `${p.year}-${pad2(p.month)}-${pad2(p.day)}`,
      `${p.year}.${pad2(p.month)}.${pad2(p.day)}`,
      `${p.year}/${pad2(p.month)}/${pad2(p.day)}`,
      `${p.year}년 ${p.month}월 ${p.day}일`,
      `${p.month}월 ${p.day}일`,
      `${pad2(p.month)}-${pad2(p.day)}`,
      `${WEEKDAYS[p.weekday]}요일`
    );
  }
  return texts;
}

function normalizeForSearch(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, "");
}

function matchesQuery(episode, query) {
  const q = normalizeForSearch(query);
  if (!q) return true;
  const haystacks = [episode.title, episode.summary, episode.show, categoryLabel(episode.category), ...dateSearchTexts(episode)];
  return haystacks.some((h) => normalizeForSearch(h).includes(q));
}

/* 요약 HTML: 이스케이프 후 구성 라벨만 볼드로 감싼다. 줄바꿈은 문단으로 나눈다. */
function summaryHtml(summary) {
  const labelPattern = SUMMARY_LABELS.map((label) =>
    label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  ).join("|");
  // 문단 시작/구분자 뒤의 라벨, 또는 콜론이 붙은 라벨만 볼드 처리한다.
  const labelRegex = new RegExp(
    `(^|[·|/;]\\s*)(${labelPattern})(?=\\s*[:：\\-—·]|\\s|$)` +
      `|(\\s)(${labelPattern})(?=\\s*[:：])`,
    "g"
  );

  return String(summary || "")
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => {
      const html = escapeHtml(paragraph).replace(
        labelRegex,
        (match, prefix1, label1, prefix2, label2) => {
          const prefix = prefix1 !== undefined ? prefix1 : prefix2;
          const label = label1 !== undefined ? label1 : label2;
          return `${prefix}<strong>${label}</strong>`;
        }
      );
      return `<p>${html}</p>`;
    })
    .join("");
}

function isPlayableLink(link) {
  return /^https?:\/\//i.test(String(link || "").trim());
}

function showTagHtml(episode) {
  const label = episode.show.trim() || categoryLabel(episode.category);
  return `<span class="show-tag">${escapeHtml(label)}</span>`;
}


/* 제목에서 쇼 이름 접두어를 뺀다 (쇼 태그가 이미 보여준다) */
function shortTitle(title) {
  return String(title || "").replace(/^출근길[^:：]*[:：]\s*/, "");
}

/* 요약에서 핵심 키워드만 뽑아 칩으로 보여준다. 전체 요약은 펼치기로 남긴다. */
function keywordsOf(summary) {
  const cleaned = String(summary || "").replace(/(\d),(\d)/g, "$1$2")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/(1부 심층|2부 추가 이슈|2부 겹친 이슈|겹친 이슈|추가 이슈|심층 이슈|실적·기업|산업·테마|매크로|사회|경제|부동산|증권·마켓|1부|2부)\s*[:：]/g, " ");
  const seen = new Set();
  const out = [];
  for (const raw of cleaned.split(/[\/,;\n]|\.\s+/)) {
    let item = raw.trim().replace(/\s+/g, " ");
    if (item.length < 2) continue;
    if (item.length > 22) {
      const cut = item.slice(0, 22);
      const space = cut.lastIndexOf(" ");
      item = (space > 8 ? cut.slice(0, space) : cut) + "…";
    }
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= 6) break;
  }
  return out;
}

function keywordChipsHtml(episode) {
  const keywords = keywordsOf(episode.summary);
  if (!keywords.length) return "";
  return `<p class="keyword-line">${keywords.map(escapeHtml).join(" · ")}</p>`;
}

function summaryDetailsHtml(episode) {
  const summary = summaryHtml(episode.summary);
  if (!summary) return "";
  return `<details class="summary-details"><summary>요약 보기</summary>` +
    `<div class="episode-summary">${summary}</div></details>`;
}

const SPOTIFY_ICON =
  `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">` +
  `<circle cx="12" cy="12" r="12" fill="#1db954"></circle>` +
  `<path d="M17.9 10.9c-3.2-1.9-8.5-2.1-11.6-1.1" fill="none" stroke="#191414" stroke-width="1.7" stroke-linecap="round"></path>` +
  `<path d="M17.4 13.5c-2.7-1.6-7-1.8-9.6-1" fill="none" stroke="#191414" stroke-width="1.5" stroke-linecap="round"></path>` +
  `<path d="M16.9 15.9c-2.2-1.3-5.6-1.4-7.7-.8" fill="none" stroke="#191414" stroke-width="1.3" stroke-linecap="round"></path>` +
  `</svg>`;

/* ---------- 렌더링 ---------- */

function renderChips() {
  const counts = { all: state.episodes.length };
  for (const ep of state.episodes) {
    counts[ep.category] = (counts[ep.category] || 0) + 1;
  }

  els.filterChips.innerHTML = CATEGORIES.filter((cat) => {
    if (cat.id === "all" || cat.id === "deepdive") return true; // 딥다이브는 항상 표시
    return (counts[cat.id] || 0) > 0; // 0편인 쇼는 숨긴다
  })
    .map((cat) => {
      const pressed = state.activeFilter === cat.id;
      return (
        `<button type="button" class="filter-chip" data-filter="${cat.id}" ` +
        `aria-pressed="${pressed}">${cat.label}` +
        `<span class="chip-count">${counts[cat.id] || 0}</span></button>`
      );
    })
    .join("");
}

function renderHero(episode) {
  if (!episode) {
    els.hero.hidden = true;
    els.hero.innerHTML = "";
    return;
  }

  const p = episode.parsed;
  const dateText = p
    ? `${p.year}년 ${p.month}월 ${p.day}일 ${WEEKDAYS[p.weekday]}요일`
    : episode.date;
  const summary = summaryHtml(episode.summary);
  const action = isPlayableLink(episode.link)
    ? `<a class="hero-listen" href="${escapeHtml(episode.link.trim())}" ` +
      `target="_blank" rel="noopener noreferrer">▶ 스포티파이에서 듣기</a>`
    : `<span class="record-only">기록만 있음</span>`;

  els.hero.innerHTML =
    `<div class="hero-meta">` +
    `<span class="hero-eyebrow">가장 최근 · ${escapeHtml(dateText)}</span>` +
    showTagHtml(episode) +
    `</div>` +
    `<h2 class="hero-title">${escapeHtml(shortTitle(episode.title))}</h2>` +
    keywordChipsHtml(episode) +
    action;
  els.hero.hidden = false;
}

function episodeCardHtml(episode) {
  const p = episode.parsed;
  const dateText = p ? `${p.month}.${p.day} ${WEEKDAYS[p.weekday]}` : episode.date;
  const action = isPlayableLink(episode.link)
    ? `<a class="spotify-button" href="${escapeHtml(episode.link.trim())}" ` +
      `target="_blank" rel="noopener noreferrer" aria-label="스포티파이에서 듣기" title="스포티파이에서 듣기">${SPOTIFY_ICON}</a>`
    : `<span class="record-only">기록만 있음</span>`;

  return (
    `<article class="episode-card">` +
    `<div class="episode-meta">` +
    `<span class="episode-date-text">${escapeHtml(dateText)}</span>` +
    showTagHtml(episode) +
    `<span class="episode-meta-spacer"></span>` +
    action +
    `</div>` +
    `<h3 class="episode-title">${escapeHtml(shortTitle(episode.title))}</h3>` +
    keywordChipsHtml(episode) +
    `</article>`
  );
}

function renderList(episodes) {
  if (episodes.length === 0) {
    els.recordList.innerHTML = "";
    return;
  }

  // 월별 그룹 (이미 최신순 정렬된 배열의 순서를 그대로 따른다)
  const groups = [];
  for (const ep of episodes) {
    const key = ep.parsed ? `${ep.parsed.year}-${ep.parsed.month}` : "unknown";
    const label = ep.parsed
      ? `${ep.parsed.year}년 ${ep.parsed.month}월`
      : "날짜 미상";
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(ep);
    } else {
      groups.push({ key, label, items: [ep] });
    }
  }

  els.recordList.innerHTML = groups
    .map(
      (group) =>
        `<section class="month-group">` +
        `<h2 class="month-heading">${escapeHtml(group.label)}</h2>` +
        group.items.map(episodeCardHtml).join("") +
        `</section>`
    )
    .join("");
}

function setStatus(message) {
  if (message) {
    els.statusMessage.textContent = message;
    els.statusMessage.hidden = false;
  } else {
    els.statusMessage.hidden = true;
  }
}

function render() {
  els.totalCount.textContent = `전체 ${state.episodes.length}편 기록`;
  renderChips();

  const filtered =
    state.activeFilter === "all"
      ? state.episodes
      : state.episodes.filter((ep) => ep.category === state.activeFilter);

  const searching = state.query.trim().length > 0;

  if (searching) {
    // 검색 중에는 히어로를 숨기고, 필터와 AND로 걸러 전부 목록에 보여준다.
    renderHero(null);
    const results = filtered.filter((ep) => matchesQuery(ep, state.query));
    els.searchResultCount.textContent = `검색 결과 ${results.length}편`;
    els.searchResultCount.hidden = false;
    renderList(results);
    setStatus(results.length === 0 ? "검색 결과가 없습니다." : null);
    return;
  }

  els.searchResultCount.hidden = true;
  const [heroEpisode, ...rest] = filtered;
  renderHero(heroEpisode || null); // 필터 적용 시 그 쇼의 가장 최근 편
  renderList(rest);
  setStatus(filtered.length === 0 ? "아직 기록이 없습니다." : null);
}

/* ---------- 데이터 로딩 ---------- */

function normalizeEpisode(raw, index) {
  const date = String(raw && raw.date != null ? raw.date : "").trim();
  const show = String(raw && raw.show != null ? raw.show : "");
  return {
    date,
    title: String(raw && raw.title != null ? raw.title : "").trim() || "(제목 없음)",
    summary: String(raw && raw.summary != null ? raw.summary : ""),
    link: String(raw && raw.link != null ? raw.link : ""),
    show,
    category: classifyShow(show),
    parsed: parseDate(date),
    index,
  };
}

async function loadEpisodes() {
  if (typeof DATA_URL !== "string" || DATA_URL.trim() === "") {
    setStatus(
      "데이터 주소가 아직 설정되지 않았습니다. config.js의 DATA_URL에 Apps Script 배포 URL을 채워 주세요."
    );
    return;
  }

  setStatus("기록을 불러오는 중…");

  try {
    const separator = DATA_URL.includes("?") ? "&" : "?";
    const response = await fetch(`${DATA_URL}${separator}sheet=episodes`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const rows = Array.isArray(data)
      ? data
      : Array.isArray(data && data.episodes)
        ? data.episodes
        : Array.isArray(data && data.data)
          ? data.data
          : null;
    if (!rows) {
      throw new Error("예상과 다른 데이터 형식");
    }

    state.episodes = rows
      .map(normalizeEpisode)
      .sort((a, b) => {
        const timeA = a.parsed ? a.parsed.time : -Infinity;
        const timeB = b.parsed ? b.parsed.time : -Infinity;
        if (timeB !== timeA) return timeB - timeA;
        return b.index - a.index; // 같은 날이면 시트 아래쪽(나중 기록)부터
      });
    state.loaded = true;
    render();
  } catch (error) {
    console.error("팟캐스트 기록을 불러오지 못했습니다.", error);
    els.hero.hidden = true;
    els.recordList.innerHTML = "";
    setStatus("기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}

/* ---------- 이벤트 ---------- */

els.searchInput.addEventListener("input", (event) => {
  state.query = event.target.value;
  if (state.loaded) render();
});

els.filterChips.addEventListener("click", (event) => {
  const chip = event.target.closest(".filter-chip");
  if (!chip) return;
  state.activeFilter = chip.dataset.filter;
  if (state.loaded) render();
});

loadEpisodes();
