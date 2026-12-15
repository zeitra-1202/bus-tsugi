(() => {
  const D = window.BUS_DATA;
  const COMPANY = { I: "伊豆箱根", T: "東海バス" };
  const WD = ["日", "月", "火", "水", "木", "金", "土"];
  const KEY = "bus-tsugi.route";

  // テスト用：?now=2026-10-04T12:00 で時刻を固定できる
  const fixed = new URLSearchParams(location.search).get("now");
  const now = () => (fixed ? new Date(fixed) : new Date());

  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

  const isHolidayDiagram = (d) => d.getDay() === 0 || d.getDay() === 6 || window.HOLIDAYS.has(ymd(d));
  const kindOf = (d) => (isHolidayDiagram(d) ? "holiday" : "weekday");
  const kindLabel = (k) => (k === "holiday" ? "土日祝ダイヤ" : "平日ダイヤ");

  const parse = (s) => {
    const [dep, arr, co, label, dest] = s.split("|");
    return { dep, arr, co, label, dest, depMin: toMin(dep) };
  };
  // 2026年度の東海バス沼津地区のみ。日本の祝日・他社便とは別に扱う。
  // 外原線: https://www.tokaibus.jp/images/6906.pdf#page=2
  // 西浦線: https://www.tokaibus.jp/rosen/winterdia_2026.html
  const inRange = (day, start, end) => start <= day && day <= end;
  const isTokaiNewYear = (day) => inRange(day, "2026-12-30", "2027-01-03");
  const isNishiuraBreak = (day) => inRange(day, "2026-12-25", "2027-01-05");
  const isYaeRoute = (id) => id === "numazu_yae" || id === "yae_numazu";
  const isFutasegawaRoute = (id) => id === "futasegawa_otemachi" || id === "otemachi_futasegawa";

  function busesFor(id, d) {
    const day = ymd(d);
    const table = D.timetable[id];
    const normal = table[kindOf(d)].map(parse);
    const buses = isYaeRoute(id) && isTokaiNewYear(day)
      ? normal.filter((b) => b.co !== "T" || b.label !== "N35")
        .concat(table.holiday.map(parse).filter((b) => b.co === "T" && b.label === "N35"))
        .sort((a, b) => a.depMin - b.depMin)
      : normal;
    return buses.filter((b) => !(
      isNishiuraBreak(day) && isFutasegawaRoute(id) && b.co === "T" && b.label === "N21"
    ));
  }

  function diagramLabel(id, date) {
    const day = ymd(date);
    if (isYaeRoute(id) && isTokaiNewYear(day)) return "東海バス 年末年始ダイヤ";
    return kindLabel(kindOf(date));
  }

  function renderFoot(date) {
    const day = ymd(date);
    const normal = `時刻表は ${D.fetched} に NAVITIME から取得。臨時の遅れ・運休は反映されない。`;
    const special = isTokaiNewYear(day);
    const school = isFutasegawaRoute(routeId) && isNishiuraBreak(day);
    const foot = document.getElementById("foot");
    foot.innerHTML = normal + (special
      ? '<br><a href="https://www.tokaibus.jp/rosen/2026_nenmatsu_nenshi.html">東海バスの年末年始の公式案内</a>' +
        (isYaeRoute(routeId) ? '（N35に反映済み）' : '。この区間の年末年始ダイヤは乗車前に各社の公式案内を確認してください。')
      : '') + (school
      ? '<br><a href="https://www.tokaibus.jp/rosen/winterdia_2026.html">西浦線の冬休み運休</a>（N21に反映済み）'
      : '');
  }

  let routeId = (() => {
    try { const v = localStorage.getItem(KEY); if (v && D.timetable[v]) return v; } catch (e) {}
    return D.routes[0].id;
  })();

  const routeName = (r) => `${D.stops[r.from]}→${D.stops[r.to]}`;

  function renderRoutes() {
    const nav = document.getElementById("routes");
    nav.innerHTML = "";
    for (const r of D.routes) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = routeName(r);
      b.setAttribute("aria-pressed", String(r.id === routeId));
      b.addEventListener("click", () => {
        routeId = r.id;
        try { localStorage.setItem(KEY, routeId); } catch (e) {}
        renderRoutes();
        render();
      });
      nav.appendChild(b);
    }
  }

  // 今日の残り＋足りなければ明日の始発から、合わせて3本
  function upcoming(t) {
    const nowMin = t.getHours() * 60 + t.getMinutes();
    const today = busesFor(routeId, t).filter((b) => b.depMin >= nowMin);
    const list = today.map((b) => ({ ...b, tomorrow: false, waitMin: b.depMin - nowMin - t.getSeconds() / 60 }));
    if (list.length < 3) {
      const tm = new Date(t); tm.setDate(tm.getDate() + 1);
      for (const b of busesFor(routeId, tm)) {
        if (list.length >= 3) break;
        list.push({ ...b, tomorrow: true, waitMin: 24 * 60 - nowMin + b.depMin });
      }
    }
    return { list: list.slice(0, 3), todayLeft: today.length };
  }

  function waitText(b) {
    if (b.tomorrow) return "明日";
    const m = Math.floor(b.waitMin);
    if (m < 1) return "まもなく";
    if (m < 60) return `あと${m}分`;
    return `あと${Math.floor(m / 60)}時間${m % 60}分`;
  }

  function metaHTML(b) {
    const r = D.routes.find((x) => x.id === routeId);
    const chips = [];
    chips.push(`<span class="chip ${b.co}">${COMPANY[b.co]}${b.label && b.label !== "休校日のみ" ? " " + b.label : ""}</span>`);
    if (b.label === "休校日のみ") chips.push(`<span class="chip warn">休校日のみ運行</span>`);
    return `<div class="meta">${chips.join("")}<span>${D.stops[r.to]}着 ${b.arr}</span><span>${b.dest}行</span></div>`;
  }

  function render() {
    const t = now();
    document.getElementById("today").textContent =
      `${t.getMonth() + 1}/${t.getDate()}(${WD[t.getDay()]}) ${diagramLabel(routeId, t)}`;

    const { list, todayLeft } = upcoming(t);
    const main = document.getElementById("main");
    let html = "";
    if (todayLeft === 0) {
      html += `<div class="done">今日のバスはもう終わり</div>`;
    }
    if (list.length) {
      const [first, ...rest] = list;
      const soon = !first.tomorrow && first.waitMin < 5;
      html += `<section class="next">
        <div class="label">${first.tomorrow ? "明日の始発" : "次のバス"}</div>
        <div class="time">${first.dep}</div>
        ${first.tomorrow ? "" : `<div class="wait${soon ? " soon" : ""}">${waitText(first)}</div>`}
        ${metaHTML(first)}
      </section>`;
      html += `<div class="later">` + rest.map((b) => `<div class="row">
          <div class="time">${b.dep}</div>
          <div class="wait">${waitText(b)}</div>
          ${metaHTML(b)}
        </div>`).join("") + `</div>`;
    }
    main.innerHTML = html;
    renderAll(t);
    renderFoot(t);
  }

  function renderAll(t) {
    const nowMin = t.getHours() * 60 + t.getMinutes();
    const buses = busesFor(routeId, t);
    const nextDep = buses.find((b) => b.depMin >= nowMin);
    const byHour = new Map();
    for (const b of buses) {
      const h = b.dep.slice(0, 2);
      if (!byHour.has(h)) byHour.set(h, []);
      byHour.get(h).push(b);
    }
    let html = "";
    for (const [h, bs] of byHour) {
      html += `<div class="h">${Number(h)}時</div><div class="m">` + bs.map((b) => {
        const cls = b === nextDep ? "nx" : b.depMin < nowMin ? "past" : "";
        const note = b.label === "休校日のみ" ? "（休校日）" : "";
        return `<span class="${cls}">${b.dep.slice(3)}${note}</span>`;
      }).join("") + `</div>`;
    }
    document.getElementById("all").innerHTML = html;
    document.querySelector("#alltable summary").textContent = `今日の時刻表をぜんぶ見る（${diagramLabel(routeId, t)}）`;
  }

  renderRoutes();
  render();
  setInterval(render, 15000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js");
  }
})();
