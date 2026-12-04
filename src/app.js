/* V3-BIG corpus status page. Plain JavaScript, no libraries. The numbers come from the JSON block "page-data",
   which build.py writes from data/*.json. */
(function () {
  'use strict';

  var D = JSON.parse(document.getElementById('page-data').textContent);
  var NS = 'http://www.w3.org/2000/svg';
  var GROUPS = D.groups;
  var GNAME = {};
  GROUPS.forEach(function (g) { GNAME[g.key] = g.name; });
  var PLAN = GROUPS.filter(function (g) { return g.key !== 'other'; });

  /* ---------- small helpers ---------- */
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function s(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]);
    });
    if (parent) parent.appendChild(e);
    return e;
  }
  function group3(str) { return str.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  /* x with k decimals. An exact tie goes to the even digit, as in Python, so that the tables that build.py writes
     and the charts show the same digits. (toFixed alone rounds an exact tie up.) */
  function fixed(x, k) {
    var up = x.toFixed(k), probe = x.toFixed(20), dot = probe.indexOf('.');
    if (!/^50*$/.test(probe.slice(dot + 1 + k))) return up;
    var down = k ? probe.slice(0, dot + 1 + k) : probe.slice(0, dot);
    return (+down.charAt(down.length - 1)) % 2 === 0 ? down : up;
  }
  /* Three significant figures, as in the report: 2,284 | 91.7 | 5.00 | 0.70 | 0.053. Same rule as fmt() in build.py. */
  function fmt(x) {
    if (x === null || x === undefined || isNaN(x)) return '–';
    var a = Math.abs(x);
    if (a === 0) return '0';
    if (a >= 99.95) return group3(fixed(x, 0));
    if (a >= 9.995) return fixed(x, 1);
    if (a >= 0.9995) return fixed(x, 2);
    return fixed(x, 1 - Math.floor(Math.log10(a)));
  }
  function fmtGb(x) { return Math.abs(x) >= 9.95 ? group3(fixed(x, 0)) : fixed(x, 1); }
  function pct(x) {
    if (x === null || x === undefined || isNaN(x)) return '–';
    if (x >= 99.95) return '100 %';
    if (x > 0 && x < 0.05) return fixed(x, 2) + ' %';
    return fixed(x, 1) + ' %';
  }
  function sum(arr, f) { return arr.reduce(function (a, b) { return a + (f ? f(b) : b); }, 0); }
  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var m = v / p;
    var steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) if (m <= steps[i] + 1e-9) return steps[i] * p;
    return 10 * p;
  }
  function ticksFor(max, plotW) {
    var want = Math.max(2, Math.min(6, Math.floor(plotW / 70)));
    var raw = max / want;
    var p = Math.pow(10, Math.floor(Math.log10(raw)));
    var m = raw / p;
    var step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
    var out = [];
    for (var v = 0; v <= max + step * 1e-6; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }

  /* ---------- tooltip (one for the page) ---------- */
  var tip = document.getElementById('tip');
  function showTip(title, lines, x, y) {
    tip.textContent = '';
    tip.appendChild(h('div', { class: 'tt', text: title }));
    lines.forEach(function (l) {
      var key = h('span', { class: 'tk' + (l.cls ? ' ' + l.cls : '') });
      tip.appendChild(h('div', { class: 'tr' }, [key, h('span', { class: 'tv', text: l.value }), h('span', { class: 'tl', text: l.label })]));
    });
    tip.hidden = false;
    var r = tip.getBoundingClientRect();
    var vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var left = x + 14, top = y + 14;
    if (left + r.width > vw - 8) left = Math.max(8, x - r.width - 14);
    if (left + r.width > vw - 8) left = Math.max(8, vw - r.width - 8);
    if (top + r.height > vh - 8) top = Math.max(8, y - r.height - 14);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip() { tip.hidden = true; }
  window.addEventListener('scroll', hideTip, { passive: true });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideTip(); });

  /* ---------- horizontal bar chart (single, stacked, with a need marker) ----------
     spec: { label, rows: [{ name, segs: [{ v, cls, inside, inCls }], total, valueText, marker, tip: [{cls,label,value}], aria }],
             max, axisTitle, tickFmt, topLabels } */
  function drawBars(host, spec) {
    host.textContent = '';
    var W = Math.max(200, Math.floor(host.clientWidth));
    var svg = s('svg', { width: W, role: 'list', 'aria-label': spec.label }, host);
    var meas = s('text', { x: -9999, y: -9999, 'aria-hidden': 'true' }, svg);
    function tw(str, cls) { meas.setAttribute('class', cls); meas.textContent = str; return meas.getComputedTextLength(); }
    function wrap(str, cls, maxW) {
      if (tw(str, cls) <= maxW) return [str];
      /* at most two lines; a break comes after a space or a hyphen; a part that is too long alone is cut */
      var parts = str.match(/[^ -]+[ -]?|[ -]/g), l1 = '', i = 0;
      while (i < parts.length && tw((l1 + parts[i]).replace(/ $/, ''), cls) <= maxW) { l1 += parts[i]; i++; }
      var l2 = parts.slice(i).join('');
      if (!l1) {
        var n = str.length;
        while (n > 1 && tw(str.slice(0, n), cls) > maxW) n--;
        l1 = str.slice(0, n); l2 = str.slice(n);
      }
      l1 = l1.replace(/ $/, ''); l2 = l2.replace(/^ +| +$/g, '');
      if (!l2) return [l1];
      if (tw(l2, cls) > maxW) {
        while (l2.length > 3 && tw(l2 + '…', cls) > maxW) l2 = l2.slice(0, -1);
        l2 = l2.replace(/\s+$/, '') + '…';
      }
      return [l1, l2];
    }

    var narrow = W < 640;
    var top = spec.topLabels || narrow;
    var tipVal = !narrow;            /* value at the end of the bar; on a narrow plot it goes to the line of the name */
    var BAR = 16, PAD_R = 4;
    var valW = 0, nameW = 0;
    spec.rows.forEach(function (r) {
      valW = Math.max(valW, r.valueText ? tw(r.valueText, 't-val') : 0);
      nameW = Math.max(nameW, tw(r.name, 't-name'));
    });
    var left = 0, right = PAD_R, plotW;
    if (!top) left = Math.min(Math.ceil(nameW) + 12, Math.floor(W * 0.3));
    right = tipVal ? Math.ceil(valW) + 14 : 6;
    plotW = Math.max(60, W - left - right);
    var max = spec.max;
    function X(v) { return left + (v / max) * plotW; }

    /* row geometry */
    var y = 6, geo = [], bands = [];
    spec.rows.forEach(function (r) {
      var lines, rowH, barY;
      if (top) {
        lines = wrap(r.name, 't-name', Math.max(80, W - (!tipVal && r.valueText ? tw(r.valueText, 't-val') + 14 : 0) - 4));
        rowH = 8 + lines.length * 16 + 5 + BAR + 10;
        barY = y + 6 + lines.length * 16 + 5;
      } else {
        lines = wrap(r.name, 't-name', left - 12);
        rowH = Math.max(32, lines.length * 16 + 12);
        barY = y + (rowH - BAR) / 2;
      }
      geo.push({ y: y, h: rowH, barY: barY, lines: lines });
      bands.push([barY - 4, barY + BAR + 4]);
      y += rowH;
    });
    var plotBottom = y + 2;
    var ticks = ticksFor(max, plotW);
    var H = plotBottom + 22 + (spec.axisTitle ? 16 : 0);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);

    /* grid and axis (hairlines, recessive) */
    var gAxis = s('g', { 'aria-hidden': 'true' }, svg);
    ticks.forEach(function (t, i) {
      var x = Math.round(X(t)) + 0.5;
      if (!top || i === 0) s('line', { x1: x, x2: x, y1: 4, y2: plotBottom, class: i === 0 ? 'base' : 'grid' }, gAxis);
      else bands.forEach(function (b) { s('line', { x1: x, x2: x, y1: b[0], y2: b[1], class: 'grid' }, gAxis); });
      var lab = s('text', { x: x, y: plotBottom + 14, class: 't-tick', 'text-anchor': i === 0 ? 'start' : (X(t) > W - 24 ? 'end' : 'middle'), text: spec.tickFmt ? spec.tickFmt(t) : (t === Math.round(t) ? group3(String(t)) : fmt(t)) }, gAxis);
      if (i === 0) lab.setAttribute('x', left);
    });
    if (spec.axisTitle) s('text', { x: left, y: plotBottom + 31, class: 't-axis', text: spec.axisTitle }, gAxis);

    /* rows */
    var rowEls = [];
    spec.rows.forEach(function (r, i) {
      var g = geo[i];
      var row = s('g', { class: 'row', role: 'listitem', tabindex: i === 0 ? 0 : -1, 'aria-label': r.aria }, svg);
      s('rect', { class: 'hit', x: 0, y: g.y, width: W, height: g.h, rx: 6 }, row);
      g.lines.forEach(function (ln, k) {
        if (top) s('text', { x: 0, y: g.y + 18 + k * 16, class: 't-name', text: ln }, row);
        else s('text', { x: left - 10, y: g.y + g.h / 2 + 4.5 - (g.lines.length - 1) * 8 + k * 16, class: 't-name', 'text-anchor': 'end', text: ln }, row);
      });
      /* segments: 2 px surface gap between neighbours; rounded data end, square at the baseline */
      var segs = r.segs.filter(function (sg) { return sg.v > 0; });
      var x0 = X(0), endX = X(r.total);
      if (r.total > 0 && endX - x0 < 2) {
        var big = segs.slice().sort(function (a, b) { return b.v - a.v; })[0];
        s('rect', { x: x0, y: g.barY, width: 2, height: BAR, class: big.cls }, row);
        endX = x0 + 2;
      } else {
        var acc = 0;
        segs.forEach(function (sg, k) {
          var a = X(acc), b = X(acc + sg.v);
          acc += sg.v;
          var last = k === segs.length - 1;
          var w = b - a - (last ? 0 : 2);
          if (w < 0.6) return;
          if (last) {
            var rad = Math.min(4, w / 2);
            s('path', { class: sg.cls, d: 'M' + a + ',' + g.barY + 'h' + (w - rad) + 'a' + rad + ',' + rad + ' 0 0 1 ' + rad + ',' + rad + 'v' + (BAR - 2 * rad) + 'a' + rad + ',' + rad + ' 0 0 1 ' + (-rad) + ',' + rad + 'h' + (-(w - rad)) + 'z' }, row);
          } else {
            s('rect', { x: a, y: g.barY, width: w, height: BAR, class: sg.cls }, row);
          }
          if (sg.inside && tw(sg.inside, 't-in') + 10 <= w) {
            s('text', { x: a + 5, y: g.barY + BAR / 2 + 4, class: 't-in ' + (sg.inCls || 'in-light'), text: sg.inside }, row);
          }
        });
      }
      var tipX = endX;
      if (r.marker !== undefined && r.marker !== null) {
        var mx = X(r.marker);
        s('line', { x1: mx, x2: mx, y1: g.barY - 4, y2: g.barY + BAR + 4, class: 'marker-halo' }, row);
        s('line', { x1: mx, x2: mx, y1: g.barY - 4, y2: g.barY + BAR + 4, class: 'marker' }, row);
        tipX = Math.max(tipX, mx + 2);
      }
      if (r.valueText) {
        if (tipVal) s('text', { x: tipX + 8, y: g.barY + BAR / 2 + 4, class: 't-val', text: r.valueText }, row);
        else s('text', { x: W - 2, y: g.y + 18, class: 't-val', 'text-anchor': 'end', text: r.valueText }, row);
      }
      row.addEventListener('pointermove', function (e) { showTip(r.name, r.tip, e.clientX, e.clientY); });
      row.addEventListener('pointerleave', hideTip);
      row.addEventListener('focus', function () {
        var b = row.getBoundingClientRect();
        showTip(r.name, r.tip, b.left + Math.min(b.width * 0.5, 260), b.top + b.height - 8);
      });
      row.addEventListener('blur', hideTip);
      row.addEventListener('keydown', function (e) {
        var j = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rowEls.length - 1 : null;
        if (j === null || j < 0 || j >= rowEls.length) return;
        e.preventDefault();
        rowEls[i].setAttribute('tabindex', -1);
        rowEls[j].setAttribute('tabindex', 0);
        rowEls[j].focus();
      });
      rowEls.push(row);
    });
    svg.removeChild(meas);
  }

  /* ---------- tall segmented bar: one whole, split into parts ----------
     spec: { label, parts: [{ name, v, cls, inside, tip: [{cls,label,value}], aria }] } */
  function drawSeg(host, spec) {
    host.textContent = '';
    var W = Math.max(200, Math.floor(host.clientWidth)), BAR = 28, PAD = 8, H = BAR + 2 * PAD;
    var svg = s('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'list', 'aria-label': spec.label }, host);
    var meas = s('text', { x: -9999, y: -9999, class: 't-in', 'aria-hidden': 'true' }, svg);
    var parts = spec.parts.filter(function (p) { return p.v > 0; });
    var total = sum(parts, function (p) { return p.v; });
    var gaps = 2 * (parts.length - 1), x = 0, els = [];
    parts.forEach(function (p, i) {
      var w = Math.max(2, (p.v / total) * (W - gaps));
      if (i === parts.length - 1) w = Math.max(2, W - x);
      var g = s('g', { class: 'row', role: 'listitem', tabindex: i === 0 ? 0 : -1, 'aria-label': p.aria }, svg);
      s('rect', { class: 'hit', x: x - 1, y: 0, width: w + 2, height: H, rx: 6 }, g);
      s('rect', { class: p.cls, x: x, y: PAD, width: w, height: BAR, rx: Math.min(4, w / 2) }, g);
      meas.textContent = p.inside || '';
      if (p.inside && meas.getComputedTextLength() + 14 <= w) s('text', { x: x + 7, y: PAD + BAR / 2 + 4, class: 't-in in-light', text: p.inside }, g);
      g.addEventListener('pointermove', function (e) { showTip(p.name, p.tip, e.clientX, e.clientY); });
      g.addEventListener('pointerleave', hideTip);
      g.addEventListener('focus', function () { var b = g.getBoundingClientRect(); showTip(p.name, p.tip, b.left + Math.min(b.width / 2, 120), b.top + b.height - 6); });
      g.addEventListener('blur', hideTip);
      g.addEventListener('keydown', function (e) {
        var j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : null;
        if (j === null || j < 0 || j >= els.length) return;
        e.preventDefault();
        els[i].setAttribute('tabindex', -1);
        els[j].setAttribute('tabindex', 0);
        els[j].focus();
      });
      els.push(g);
      x += w + 2;
    });
    svg.removeChild(meas);
  }

  function setLegend(el, items) {
    el.textContent = '';
    items.forEach(function (it) {
      el.appendChild(h('li', null, [h('span', { class: 'sw ' + it.cls, 'aria-hidden': 'true' }), it.label]));
    });
    el.hidden = items.length === 0;
  }
  function setTable(el, t) {
    el.textContent = '';
    var capId = el.id + '-cap';
    var table = h('table', { class: 'plain', 'aria-labelledby': capId });
    el.appendChild(h('p', { class: 'tcap', id: capId, text: t.caption }));
    var trh = h('tr');
    function isText(i) { return i === 0 || (t.textCols && t.textCols.indexOf(i) >= 0); }
    t.cols.forEach(function (c, i) { trh.appendChild(h('th', { scope: 'col', class: isText(i) ? '' : 'num', text: c })); });
    table.appendChild(h('thead', null, [trh]));
    var tb = h('tbody');
    t.rows.forEach(function (r) {
      var tr = h('tr');
      r.forEach(function (c, i) {
        tr.appendChild(i === 0 ? h('th', { scope: 'row', text: c }) : h('td', { class: isText(i) ? '' : 'num', text: c }));
      });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    el.appendChild(h('div', { class: 'tablewrap' }, [table]));
  }

  /* ---------- chart registry: controls, legend, table view ---------- */
  var charts = [];
  function chart(id, state, build) {
    var fig = document.getElementById(id);
    if (!fig) return;
    var plot = fig.querySelector('.plot'), legend = fig.querySelector('.legend'), note = fig.querySelector('.chart-note');
    var alt = fig.querySelector('.alt'), tbtn = fig.querySelector('.alt-btn');
    function render() {
      var spec = build(state);
      if (spec.parts) drawSeg(plot, spec); else drawBars(plot, spec);
      setLegend(legend, spec.legend || []);
      if (note) note.textContent = spec.note || '';
      setTable(alt, spec.table);
    }
    fig.querySelectorAll('.seg[data-ctl]').forEach(function (seg) {
      var key = seg.getAttribute('data-ctl');
      seg.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () {
          state[key] = b.getAttribute('data-v');
          seg.querySelectorAll('button').forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
          render();
        });
      });
    });
    tbtn.addEventListener('click', function () {
      var open = alt.hidden;
      alt.hidden = !open;
      tbtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      tbtn.textContent = open ? 'Hide the table' : 'Show the numbers as a table';
    });
    charts.push({ el: plot, render: render, w: 0 });
    render();
  }

  /* ---------- chart 1: supply against need ---------- */
  chart('chart-supply', { bars: 'unique', need: 'goal' }, function (st) {
    var needKey = st.need === 'goal' ? 'need_goal_b' : 'need_first_b';
    var needName = st.need === 'goal' ? 'need at ' + D.goal_t + ' T' : 'need at ' + D.first_phase_t + ' T';
    var uniq = st.bars === 'unique';
    var rows = PLAN.map(function (g) {
      var v = uniq ? g.unique_b : g.collected_b, need = g[needKey], ratio = g.unique_b / need;
      return {
        name: g.name, total: v, marker: need,
        segs: [{ v: v, cls: 'f-' + g.key }],
        valueText: fmt(v) + ' B' + (uniq ? ' · ' + ratio.toFixed(1) + '× need' : ''),
        tip: [
          { cls: 'f-' + g.key, value: fmt(g.unique_b) + ' B', label: 'unique tokens held' },
          { cls: '', value: fmt(g.collected_b) + ' B', label: 'tokens collected' },
          { cls: '', value: fmt(need) + ' B', label: needName + ' (' + g.plan_share_pct + ' % of the run)' },
          { cls: '', value: ratio.toFixed(1) + '×', label: 'unique tokens ÷ ' + needName }
        ],
        aria: g.name + ': ' + fmt(g.unique_b) + ' billion unique tokens held, ' + fmt(g.collected_b) + ' billion collected, ' + needName + ' ' + fmt(need) + ' billion, ' + ratio.toFixed(1) + ' times the need.'
      };
    });
    var max = niceMax(Math.max.apply(null, rows.map(function (r) { return Math.max(r.total, r.marker); })));
    return {
      label: (uniq ? 'Unique tokens held' : 'Tokens collected') + ' for each group of the plan, with the ' + needName,
      rows: rows, max: max, axisTitle: 'Tokens, B (billion)',
      legend: [{ cls: 'f-any', label: (uniq ? 'Bar: unique tokens held' : 'Bar: tokens collected') + ' (one colour for each group)' }, { cls: 'mark', label: 'Line: ' + needName + ' = share in the plan × run length' }],
      note: uniq ? 'A ratio below 1 means that the group needs repeats or more data at this run length.' : 'Tokens collected are summed by the main group of each data set. Unique tokens use the split of the data sets that feed two groups.',
      table: {
        caption: 'Supply and need for each group of the plan, in B (billion) tokens.',
        cols: ['Group', 'Share in the plan', 'Need at ' + D.first_phase_t + ' T', 'Need at ' + D.goal_t + ' T', 'Tokens collected', 'Unique tokens held', 'Unique ÷ need at ' + D.goal_t + ' T', 'Largest sources (unique tokens, B)'],
        textCols: [7],
        rows: PLAN.map(function (g) {
          return [g.name, g.plan_share_pct + ' %', fmt(g.need_first_b), fmt(g.need_goal_b), fmt(g.collected_b), fmt(g.unique_b), (g.unique_b / g.need_goal_b).toFixed(1),
            g.largest.map(function (l) { return l[0] + ' ' + fmt(l[1]); }).join('; ')];
        }).concat([['Total, seven groups', '100 %', fmt(sum(PLAN, function (g) { return g.need_first_b; })), fmt(sum(PLAN, function (g) { return g.need_goal_b; })),
          fmt(sum(PLAN, function (g) { return g.collected_b; })), fmt(sum(PLAN, function (g) { return g.unique_b; })),
          (sum(PLAN, function (g) { return g.unique_b; }) / sum(PLAN, function (g) { return g.need_goal_b; })).toFixed(1), '']])
      }
    };
  });

  /* ---------- chart 2: data sets ranked ---------- */
  var MEAS = {
    unique: { f: function (d) { return d.unique_b; }, unit: ' B', name: 'Unique tokens', axis: 'Unique tokens, B (billion)' },
    collected: { f: function (d) { return d.collected_b; }, unit: ' B', name: 'Tokens collected', axis: 'Tokens collected, B (billion)' },
    docs: { f: function (d) { return d.docs_m; }, unit: ' M', name: 'Documents', axis: 'Documents, M (million)' },
    text: { f: function (d) { return d.text_gb; }, unit: ' GB', name: 'Text size', axis: 'Text, GB', fmt: fmtGb }
  };
  chart('chart-ranked', { measure: 'unique', group: 'all' }, function (st) {
    var m = MEAS[st.measure];
    var all = D.datasets.filter(function (d) { return st.group === 'all' || d.group === st.group; });
    var sorted = all.slice().sort(function (a, b) { return m.f(b) - m.f(a); });
    var shown = st.group === 'all' ? sorted.slice(0, 20) : sorted;
    var rows = shown.map(function (d) {
      return {
        name: d.name, total: m.f(d), segs: [{ v: m.f(d), cls: 'f-' + d.group }], valueText: (m.fmt || fmt)(m.f(d)) + m.unit,
        tip: [
          { cls: 'f-' + d.group, value: GNAME[d.group], label: 'group' },
          { cls: '', value: fmt(d.unique_b) + ' B', label: 'unique tokens' },
          { cls: '', value: fmt(d.collected_b) + ' B', label: 'tokens collected' },
          { cls: '', value: fmt(d.docs_m) + ' M', label: 'documents' },
          { cls: '', value: fmtGb(d.text_gb) + ' GB', label: 'text' }
        ],
        aria: d.name + ', ' + GNAME[d.group] + ': ' + (m.fmt || fmt)(m.f(d)) + m.unit + ' ' + m.name.toLowerCase() + '.'
      };
    });
    var present = GROUPS.filter(function (g) { return shown.some(function (d) { return d.group === g.key; }); });
    return {
      label: 'Data sets ranked by ' + m.name.toLowerCase(), rows: rows, topLabels: true,
      max: niceMax(Math.max.apply(null, rows.map(function (r) { return r.total; }))), axisTitle: m.axis,
      legend: present.length > 1 ? present.map(function (g) { return { cls: 'f-' + g.key, label: g.name }; }) : [],
      note: st.group === 'all' ? 'The 20 largest of ' + D.datasets.length + ' data sets by ' + m.name.toLowerCase() + '. Select a group to see all its data sets.' : 'All ' + shown.length + ' data sets of the group "' + GNAME[st.group] + '".',
      table: {
        caption: 'Data sets ranked by ' + m.name.toLowerCase() + (st.group === 'all' ? ' (all ' + sorted.length + ' data sets).' : ' (group: ' + GNAME[st.group] + ').'),
        cols: ['Data set', 'Group', 'Unique tokens (B)', 'Tokens collected (B)', 'Documents (M)', 'Text (GB)'], textCols: [1],
        rows: sorted.map(function (d) { return [d.name, GNAME[d.group], fmt(d.unique_b), fmt(d.collected_b), fmt(d.docs_m), fmtGb(d.text_gb)]; })
      }
    };
  });

  /* ---------- chart 3: target languages by kind ---------- */
  chart('chart-languages', { mode: 'tokens' }, function (st) {
    var share = st.mode === 'share';
    var K = [{ k: 'native', cls: 'f-s1', label: 'Native text (web, PDF, curated and partner)' }, { k: 'synthetic', cls: 'f-s2', label: 'Synthetic text' }, { k: 'translated', cls: 'f-s3', label: 'Translated text (HPLT-MT)' }];
    var rows = D.languages.map(function (l) {
      var kb = l.kinds_b;
      var v = { native: kb['Web'] + kb['PDF'] + kb['Curated and partner'], synthetic: kb['Synthetic'], translated: kb['Translated'] };
      var tot = v.native + v.synthetic + v.translated;
      return {
        name: l.name, total: share ? 100 : tot,
        segs: K.map(function (k) {
          var p = 100 * v[k.k] / tot;
          return { v: share ? p : v[k.k], cls: k.cls, inside: share && p >= 3 ? pct(p) : null, inCls: 'in-light' };
        }),
        valueText: fmt(tot) + ' B',
        tip: [
          { cls: 'f-s1', value: fmt(kb['Web']) + ' B', label: 'web' },
          { cls: 'f-s1', value: fmt(kb['PDF']) + ' B', label: 'PDF' },
          { cls: 'f-s1', value: fmt(kb['Curated and partner']) + ' B', label: 'curated and partner' },
          { cls: 'f-s2', value: fmt(kb['Synthetic']) + ' B', label: 'synthetic' },
          { cls: 'f-s3', value: fmt(kb['Translated']) + ' B (' + pct(100 * v.translated / tot) + ')', label: 'translated' },
          { cls: '', value: fmt(tot) + ' B', label: 'total unique tokens' }
        ],
        aria: l.name + ': ' + fmt(tot) + ' billion unique tokens. Native ' + fmt(v.native) + ', synthetic ' + fmt(v.synthetic) + ', translated ' + fmt(v.translated) + ' billion (' + pct(100 * v.translated / tot) + ').'
      };
    });
    var kinds = D.language_kinds;
    var totals = kinds.map(function (k) { return sum(D.languages, function (l) { return l.kinds_b[k]; }); });
    return {
      label: 'Unique tokens of each target language by kind of text' + (share ? ', as shares' : ''),
      rows: rows, max: share ? 100 : niceMax(Math.max.apply(null, rows.map(function (r) { return r.total; }))),
      axisTitle: share ? 'Share of the unique tokens, %' : 'Unique tokens, B (billion)',
      tickFmt: share ? function (t) { return t + ' %'; } : null,
      legend: K.map(function (k) { return { cls: k.cls, label: k.label }; }),
      note: 'The number at each row is the total of the language. Faroese has no translated text.',
      table: {
        caption: 'Unique tokens for each target language and kind of text, in B (billion).',
        cols: ['Language'].concat(kinds).concat(['Total', 'Share translated']),
        rows: D.languages.map(function (l) {
          var tot = sum(kinds, function (k) { return l.kinds_b[k]; });
          return [l.name].concat(kinds.map(function (k) { return fmt(l.kinds_b[k]); })).concat([fmt(tot), pct(100 * l.kinds_b['Translated'] / tot)]);
        }).concat([['Total'].concat(totals.map(fmt)).concat([fmt(sum(totals)), pct(100 * totals[kinds.indexOf('Translated')] / sum(totals))])])
      }
    };
  });

  /* ---------- chart 4: composition against the two earlier corpora ---------- */
  chart('chart-models', { mode: 'share' }, function (st) {
    var share = st.mode === 'share';
    var M = D.models;
    var byKey = {};
    M.groups.forEach(function (g) { byKey[g.key] = g; });
    function plan(total) { return function (g) { return g.v3_big_share_pct / 100 * total; }; }
    var defs = [
      { name: 'V2-8B (as trained)', total: M.v2_8b_total_b, f: function (g) { return g.v2_8b_share_pct; }, t: function (g) { return g.v2_8b_tokens_b; } },
      { name: 'NOLMA-8B (as planned)', total: M.nolma_8b_total_b, f: function (g) { return g.nolma_8b_share_pct; }, t: function (g) { return g.nolma_8b_tokens_b; } }
    ];
    if (share) defs.push({ name: 'V3-BIG (plan of 6 November 2026)', total: null, f: function (g) { return g.v3_big_share_pct; }, t: null });
    else {
      defs.push({ name: 'V3-BIG, first ' + D.first_phase_t + ' T (plan)', total: D.first_phase_t * 1000, f: function (g) { return g.v3_big_share_pct; }, t: plan(D.first_phase_t * 1000) });
      defs.push({ name: 'V3-BIG, goal of ' + D.goal_t + ' T (plan)', total: D.goal_t * 1000, f: function (g) { return g.v3_big_share_pct; }, t: plan(D.goal_t * 1000) });
    }
    var rows = defs.map(function (d) {
      var segs = PLAN.map(function (g) {
        var p = d.f(byKey[g.key]), tok = d.t ? d.t(byKey[g.key]) : null;
        return { v: share ? p : tok, cls: 'f-' + g.key, inside: p >= 3 ? (share ? Math.round(p) + ' %' : fmt(tok)) : null, inCls: g.key === 'code' ? 'in-code' : 'in-light', p: p, tok: tok, name: g.name, key: g.key };
      });
      return {
        name: d.name, total: sum(segs, function (x) { return x.v; }), segs: segs,
        valueText: share ? '' : fmt(d.total) + ' B',
        tip: segs.map(function (x) { return { cls: 'f-' + x.key, value: pct(x.p) + (x.tok !== null ? ' · ' + fmt(x.tok) + ' B' : ''), label: x.name }; }),
        aria: d.name + ': ' + segs.map(function (x) { return x.name + ' ' + pct(x.p); }).join(', ') + '.'
      };
    });
    return {
      label: 'Share of the training tokens for each group, in three corpora', rows: rows,
      max: share ? 100 : niceMax(Math.max.apply(null, rows.map(function (r) { return r.total; }))),
      axisTitle: share ? 'Share of the training tokens, %' : 'Training tokens, B (billion)',
      tickFmt: share ? function (t) { return t + ' %'; } : null,
      legend: PLAN.map(function (g) { return { cls: 'f-' + g.key, label: g.name }; }),
      note: 'V2-8B: tokens read in training. NOLMA-8B: planned tokens of the whole run. V3-BIG: shares of the plan of 6 November 2026.',
      table: {
        caption: 'Tokens for each group in the three corpora. Shares in % of the training tokens; tokens in B (billion).',
        cols: ['Group', 'V2-8B share', 'V2-8B tokens', 'NOLMA-8B share', 'NOLMA-8B tokens', 'V3-BIG share', 'V3-BIG need at ' + D.first_phase_t + ' T', 'V3-BIG need at ' + D.goal_t + ' T'],
        rows: PLAN.map(function (g) {
          var x = byKey[g.key];
          return [g.name, pct(x.v2_8b_share_pct), fmt(x.v2_8b_tokens_b), pct(x.nolma_8b_share_pct), fmt(x.nolma_8b_tokens_b), x.v3_big_share_pct + ' %', fmt(g.need_first_b), fmt(g.need_goal_b)];
        }).concat([['Total', '100 %', fmt(M.v2_8b_total_b), '100 %', fmt(M.nolma_8b_total_b), '100 %', fmt(D.first_phase_t * 1000), fmt(D.goal_t * 1000)]])
      }
    };
  });

  /* ---------- chart 5: labels of the October sources ---------- */
  chart('chart-labels', { view: 'flags' }, function (st) {
    var L = D.labels_october, G = L.groups;
    if (st.view === 'flags') {
      var K = [{ k: 'regex_only', cls: 'f-s1', label: 'Only the regex rules' }, { k: 'both', cls: 'f-s2', label: 'Both detectors' }, { k: 'propella_only', cls: 'f-s3', label: 'Only Propella ("contains personal data")' }];
      var rows = G.map(function (g) {
        var p = function (k) { return 100 * g[k] / g.kept_documents; };
        var tot = p('regex_only') + p('both') + p('propella_only');
        return {
          name: g.name, total: tot, segs: K.map(function (k) { return { v: p(k.k), cls: k.cls }; }), valueText: pct(tot),
          tip: K.map(function (k) { return { cls: k.cls, value: pct(p(k.k)) + ' · ' + fmt(g[k.k] / 1e6) + ' M', label: k.label.toLowerCase() }; }).concat([
            { cls: '', value: pct(tot), label: 'documents with a flag' },
            { cls: '', value: pct(p('with_propella_label')), label: 'documents with a Propella label' },
            { cls: '', value: fmt(g.kept_documents / 1e6) + ' M', label: 'kept documents' }]),
          aria: g.name + ': ' + pct(tot) + ' of ' + fmt(g.kept_documents / 1e6) + ' million kept documents have a personal-data flag. Only regex ' + pct(p('regex_only')) + ', both ' + pct(p('both')) + ', only Propella ' + pct(p('propella_only')) + '.'
        };
      });
      return {
        label: 'Share of documents with a personal-data flag, for each group, sources collected in October', rows: rows,
        max: niceMax(Math.max.apply(null, rows.map(function (r) { return r.total; }))), axisTitle: 'Share of the kept documents, %',
        tickFmt: function (t) { return t + ' %'; },
        legend: K.map(function (k) { return { cls: k.cls, label: k.label }; }),
        note: 'A flag is a label, not a removal: the values are replaced and the documents stay. The two detectors agree on few documents, so GLiNER reads all documents that Propella flags.',
        table: {
          caption: 'Labels for each group, sources collected in October: documents kept after the removal of duplicates and the opt-out match.',
          cols: ['Group', 'Kept documents (M)', 'With a Propella label', 'Regex hit', 'Propella: contains personal data', 'Both detectors', 'Only regex', 'Only Propella'],
          rows: G.map(function (g) {
            var p = function (k) { return pct(100 * g[k] / g.kept_documents); };
            return [g.name, fmt(g.kept_documents / 1e6), p('with_propella_label'), p('regex_hit'), p('propella_personal_data'), p('both'), p('regex_only'), p('propella_only')];
          }).concat([(function () {
            var p = function (k) { return pct(100 * L[k] / L.kept_documents); };
            return ['All October sources', fmt(L.kept_documents / 1e6), p('with_propella_label'), p('regex_hit'), p('propella_personal_data'), p('both'), p('regex_only'), p('propella_only')];
          })()])
        }
      };
    }
    var Q = D.quality_order;
    var rowsQ = G.map(function (g) {
      var q = g.quality_pct_of_tokens;
      var hi = q.good + q.excellent;
      return {
        name: g.name, total: 100, segs: Q.map(function (k, i) { return { v: q[k], cls: 'f-q' + (i + 1) }; }), valueText: pct(hi) + ' good or excellent',
        tip: Q.map(function (k, i) { return { cls: 'f-q' + (i + 1), value: pct(q[k]), label: k }; }),
        aria: g.name + ': ' + Q.map(function (k) { return k + ' ' + pct(q[k]); }).join(', ') + '.'
      };
    });
    return {
      label: 'Propella content quality, share of the tokens at each level, for each group, sources collected in October', rows: rowsQ, max: 100,
      axisTitle: 'Share of the labelled tokens, %', tickFmt: function (t) { return t + ' %'; },
      legend: Q.map(function (k, i) { return { cls: 'f-q' + (i + 1), label: k.charAt(0).toUpperCase() + k.slice(1) }; }),
      note: 'Five levels of the Propella label "content quality", from unacceptable to excellent. The build removes the level "unacceptable".',
      table: {
        caption: 'Propella content quality: share of the labelled tokens at each level, sources collected in October.',
        cols: ['Group'].concat(Q.map(function (k) { return k.charAt(0).toUpperCase() + k.slice(1); })),
        rows: G.map(function (g) { return [g.name].concat(Q.map(function (k) { return pct(g.quality_pct_of_tokens[k]); })); })
      }
    };
  });

  /* ---------- chart 6: Dynaword collections, text flagged as held against text not found in the pool ---------- */
  /* Measured tokens: below 0.1 B in M, else in B with three decimals. Same rule as dw_tok() in build.py. */
  function dwTok(b) { return b < 0.1 ? Math.round(b * 1000) + ' M' : b.toFixed(3) + ' B'; }
  chart('chart-dynaword', { mode: 'tokens' }, function (st) {
    var share = st.mode === 'share';
    var K = [{ k: 'held', cls: 'f-other', label: 'Flagged as held text' }, { k: 'other', cls: 'f-s1', label: 'Not found in the pool' }, { k: 'forum', cls: 'f-s2', label: 'Not found in the pool: forum posts and blogs (not established)' }];
    var rows = D.dynaword.map(function (c) {
      var v = { held: c.held_b, other: c.new_b - c.new_forum_b, forum: c.new_forum_b };
      var newPct = 100 * c.new_b / c.measured_b;
      return {
        name: c.name, total: share ? 100 : c.measured_b,
        segs: K.map(function (k) {
          var p = 100 * v[k.k] / c.measured_b;
          return { v: share ? p : v[k.k], cls: k.cls, inside: share && p >= 4 ? Math.round(p) + ' %' : null, inCls: 'in-light' };
        }),
        valueText: share ? Math.round(newPct) + ' % not found' : dwTok(c.new_b) + ' not found',
        tip: [
          { cls: 'f-other', value: dwTok(c.held_b) + ' (' + Math.round(100 - newPct) + ' %)', label: 'flagged as held text' },
          { cls: 'f-s1', value: dwTok(v.other), label: 'not found in the pool, without forum posts and blogs' },
          { cls: 'f-s2', value: dwTok(v.forum), label: 'not found in the pool: forum posts and blogs' },
          { cls: '', value: dwTok(c.measured_b), label: 'tokens measured' }
        ],
        aria: c.name + ': ' + dwTok(c.measured_b) + ' tokens measured. Flagged as held text ' + dwTok(c.held_b) + ' (' + Math.round(100 - newPct) + ' %). Not found in the pool ' + dwTok(c.new_b) + ', of which forum posts and blogs ' + dwTok(v.forum) + '.'
      };
    });
    function tot(f) { return sum(D.dynaword, f); }
    var T = { m: tot(function (c) { return c.measured_b; }), h: tot(function (c) { return c.held_b; }), n: tot(function (c) { return c.new_b; }), f: tot(function (c) { return c.new_forum_b; }) };
    return {
      label: 'Dynaword collections: text flagged as held and text not found in the pool' + (share ? ', as shares of each collection' : ', in tokens'),
      rows: rows, max: share ? 100 : niceMax(Math.max.apply(null, rows.map(function (r) { return r.total; }))),
      axisTitle: share ? 'Share of the measured tokens, %' : 'Tokens of the project tokenizer, B (billion)',
      tickFmt: share ? function (t) { return t + ' %'; } : null,
      legend: K.map(function (k) { return { cls: k.cls, label: k.label }; }),
      note: share ? 'The number at each row is the share of the collection that is not found in the pool (provisional measure).' : 'The number at each row is the text not found in the pool (provisional measure). The bars of Faroese, Icelandic and Norwegian are small at this scale: the view "Share of each collection" shows their split.',
      table: {
        caption: 'Dynaword collections: tokens of the project tokenizer, provisional measure of the overlap with the text of the pool.',
        cols: ['Collection', 'Tokens measured', 'Flagged as held text', 'Share flagged as held', 'Not found in the pool', 'Of it: forum posts and blogs', 'Not found in the pool, without forum posts and blogs'],
        rows: D.dynaword.map(function (c) {
          return [c.name, dwTok(c.measured_b), dwTok(c.held_b), Math.round(100 * c.held_b / c.measured_b) + ' %', dwTok(c.new_b), c.new_forum_b ? dwTok(c.new_forum_b) : '0', dwTok(c.new_b - c.new_forum_b)];
        }).concat([['All five collections', T.m.toFixed(1) + ' B', T.h.toFixed(1) + ' B', Math.round(100 * T.h / T.m) + ' %', T.n.toFixed(1) + ' B', T.f.toFixed(1) + ' B', (T.n - T.f).toFixed(1) + ' B']])
      }
    };
  });

  /* ---------- chart 7: the pool by proposed status in data_v8 (one segmented bar) ---------- */
  chart('chart-selection', {}, function () {
    var P = D.selection, total = sum(P, function (p) { return p.tokens_b; });
    function t(v) { return fixed(v / 1000, 2) + ' T'; }
    return {
      label: 'Unique tokens of the pool by proposed status in data_v8',
      parts: P.map(function (p) {
        var sh = pct(100 * p.tokens_b / total);
        return {
          name: p.label, v: p.tokens_b, cls: p.cls, inside: t(p.tokens_b),
          tip: [{ cls: p.cls, value: t(p.tokens_b) + ' · ' + sh, label: 'of the unique tokens of the pool' }],
          aria: p.label + ': ' + t(p.tokens_b) + ' unique tokens, ' + sh + ' of the pool.'
        };
      }),
      legend: P.map(function (p) { return { cls: p.cls, label: p.label }; }),
      note: 'One bar for the ' + t(total) + ' unique tokens of the pool. A part that is too narrow for its number has the number in the table.',
      table: {
        caption: 'The pool by proposed status in data_v8: unique tokens, before the rules that remove documents.',
        cols: ['Proposed status', 'Unique tokens (B)', 'Unique tokens (T)', 'Share of the pool'],
        rows: P.map(function (p) { return [p.label, fmt(p.tokens_b), fixed(p.tokens_b / 1000, 2), pct(100 * p.tokens_b / total)]; })
          .concat([['The pool', fmt(total), fixed(total / 1000, 2), '100 %']])
      }
    };
  });

  /* ---------- chart 8: the text of each group by state of the processing ---------- */
  chart('chart-state', { mode: 'tokens' }, function (st) {
    var share = st.mode === 'share';
    var K = [{ k: 'build_b', cls: 'f-s1', label: 'In the first accepted build' },
      { k: 'october_rest_b', cls: 'f-other', label: 'Collected in October, not in the first build' },
      { k: 'november_b', cls: 'f-s2', label: 'Collected in November: labels in work, no build yet' }];
    var G = D.state_groups;
    function tot(g) { return g.build_b + g.october_rest_b + g.november_b; }
    var rows = G.map(function (g) {
      var t = tot(g), pb = 100 * g.build_b / t;
      return {
        name: g.name, total: share ? 100 : t,
        segs: K.map(function (k) {
          var p = 100 * g[k.k] / t;
          return { v: share ? p : g[k.k], cls: k.cls, inside: share && p >= 6 ? Math.round(p) + ' %' : null, inCls: 'in-light' };
        }),
        valueText: share ? fmt(g.build_b) + ' of ' + fmt(t) + ' B in the build' : fmt(t) + ' B · ' + Math.round(pb) + ' % in the build',
        tip: K.map(function (k) { return { cls: k.cls, value: fmt(g[k.k]) + ' B (' + pct(100 * g[k.k] / t) + ')', label: k.label.toLowerCase() }; })
          .concat([{ cls: '', value: fmt(t) + ' B', label: 'unique tokens of the group' }]),
        aria: g.name + ': ' + fmt(t) + ' billion unique tokens. In the first accepted build ' + fmt(g.build_b) + ' billion (' + pct(pb) + '), collected in October and not in the build ' + fmt(g.october_rest_b) + ' billion, collected in November ' + fmt(g.november_b) + ' billion.'
      };
    });
    var sums = K.map(function (k) { return sum(G, function (g) { return g[k.k]; }); }), all = sum(sums);
    return {
      label: 'Unique tokens of each group by state of the processing' + (share ? ', as shares' : ''),
      rows: rows, max: share ? 100 : niceMax(Math.max.apply(null, rows.map(function (r) { return r.total; }))),
      axisTitle: share ? 'Share of the unique tokens of the group, %' : 'Unique tokens, B (billion)',
      tickFmt: share ? function (t) { return t + ' %'; } : null,
      legend: K.map(function (k) { return { cls: k.cls, label: k.label }; }),
      note: D.state_note,
      table: {
        caption: 'Unique tokens of each group by state of the processing, in B (billion).',
        cols: ['Group'].concat(K.map(function (k) { return k.label; })).concat(['Total', 'Share in the build']),
        rows: G.map(function (g) { return [g.name, fmt(g.build_b), fmt(g.october_rest_b), fmt(g.november_b), fmt(tot(g)), pct(100 * g.build_b / tot(g))]; })
          .concat([['The pool'].concat(sums.map(fmt)).concat([fmt(all), pct(100 * sums[0] / all)])])
      }
    };
  });

  /* ---------- chart 9: target languages, the part of the need that native text can carry ---------- */
  chart('chart-native', {}, function () {
    var K = [{ cls: 'f-s1', label: 'Native text in the first accepted build' },
      { cls: 'f-s3', label: 'Native text collected, not in a build yet' },
      { cls: 'f-other', label: 'Not covered by native text' }];
    var L = D.native_need.map(function (l) {
      var a = Math.min(100, 100 * l.native_build_b * l.pass_limit / l.need_b);
      var b = Math.min(100, 100 * (l.native_build_b + l.native_other_b) * l.pass_limit / l.need_b);
      return { l: l, a: a, b: b - a, c: 100 - b };
    });
    var rows = L.map(function (x) {
      var l = x.l, v = [x.a, x.b, x.c];
      return {
        name: l.name, total: 100,
        segs: v.map(function (p, i) { return { v: p, cls: K[i].cls, inside: p >= 6 ? Math.round(p) + ' %' : null, inCls: 'in-light' }; }),
        valueText: 'need ' + fmt(l.need_b) + ' B',
        tip: [
          { cls: '', value: fmt(l.need_b) + ' B', label: 'tokens to read: ' + l.share_pct + ' % of ' + D.goal_t + ' T' },
          { cls: '', value: l.pass_limit + ' passes', label: 'pass limit (proposal)' },
          { cls: 'f-s1', value: fmt(l.native_build_b) + ' B unique · ' + pct(x.a), label: 'native text in the first accepted build' },
          { cls: 'f-s3', value: fmt(l.native_other_b) + ' B unique · ' + pct(x.b), label: 'native text collected, not in a build yet' },
          { cls: 'f-other', value: fmt(l.need_b * x.c / 100) + ' B · ' + pct(x.c), label: 'not covered by native text' }
        ],
        aria: l.name + ': need ' + fmt(l.need_b) + ' billion tokens. Native text in the first accepted build covers ' + pct(x.a) + ', native text that is not in a build yet ' + pct(x.b) + ', not covered by native text ' + pct(x.c) + '.'
      };
    });
    return {
      label: 'Part of the need of each target language that native text can carry',
      rows: rows, max: 100, axisTitle: 'Share of the need of the language, %', tickFmt: function (t) { return t + ' %'; },
      legend: K.map(function (k) { return { cls: k.cls, label: k.label }; }),
      note: D.native_note,
      table: {
        caption: 'Need and native text for each target language. Tokens in B (billion). A covered share is the unique tokens times the pass limit, divided by the need.',
        cols: ['Language', 'Share in the plan', 'Need (tokens to read)', 'Pass limit', 'Native text in the first accepted build (unique)', 'Native text not in a build yet (unique)', 'Covered by the build', 'Covered by all native text', 'Not covered by native text'],
        rows: L.map(function (x) {
          var l = x.l;
          return [l.name, l.share_pct + ' %', fmt(l.need_b), String(l.pass_limit), fmt(l.native_build_b), fmt(l.native_other_b), pct(x.a), pct(x.a + x.b), pct(x.c)];
        })
      }
    };
  });

  /* redraw on width change */
  if (window.ResizeObserver) {
    var pending = false;
    var ro = new ResizeObserver(function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () {
        pending = false;
        charts.forEach(function (c) {
          var w = Math.floor(c.el.clientWidth);
          if (w && w !== c.w) { c.w = w; c.render(); }
        });
      });
    });
    charts.forEach(function (c) { c.w = Math.floor(c.el.clientWidth); ro.observe(c.el); });
  }

  /* ---------- data set table: sort, filter, fold, flat list ---------- */
  (function () {
    var table = document.getElementById('ds');
    if (!table) return;
    var bodies = Array.prototype.slice.call(table.querySelectorAll('tbody.grp'));
    var flat = document.getElementById('ds-flat');
    var rows = Array.prototype.slice.call(table.querySelectorAll('tr.ds-row'));
    var heads = Array.prototype.slice.call(table.querySelectorAll('thead th[data-sort]'));
    var count = document.getElementById('ds-count');
    var input = document.getElementById('ds-filter');
    var st = { key: null, dir: 1, view: 'group', q: '' };
    rows.forEach(function (r) { r._text = r.textContent.toLowerCase(); });

    function cmp(a, b) {
      if (!st.key) return (+a.dataset.idx) - (+b.dataset.idx);
      var th = table.querySelector('thead th[data-sort="' + st.key + '"]');
      var x = a.dataset[st.key], y = b.dataset[st.key], d;
      if (th.dataset.type === 'num') d = (+x) - (+y); else d = x.localeCompare(y, 'en', { sensitivity: 'base' });
      return (d * st.dir) || ((+a.dataset.idx) - (+b.dataset.idx));
    }
    function place() {
      table.classList.toggle('flat', st.view === 'flat');
      if (st.view === 'flat') {
        rows.slice().sort(cmp).forEach(function (r) { flat.appendChild(r); });
        flat.hidden = false;
      } else {
        flat.hidden = true;
        bodies.forEach(function (tb) {
          var sub = tb.querySelector('tr.sub-row');
          rows.filter(function (r) { return r.dataset.group === tb.dataset.group; }).sort(cmp).forEach(function (r) { tb.insertBefore(r, sub); });
        });
      }
      heads.forEach(function (th) {
        if (th.dataset.sort === st.key) th.setAttribute('aria-sort', st.dir === 1 ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort');
      });
    }
    function filter() {
      var terms = st.q.toLowerCase().split(/\s+/).filter(Boolean), n = 0;
      rows.forEach(function (r) {
        var ok = terms.every(function (t) { return r._text.indexOf(t) >= 0; });
        r.hidden = !ok;
        if (ok) n++;
      });
      table.classList.toggle('filtered', terms.length > 0);
      if (terms.length) bodies.forEach(function (tb) { fold(tb, false); });
      bodies.forEach(function (tb) {
        var any = rows.some(function (r) { return r.dataset.group === tb.dataset.group && !r.hidden; });
        tb.hidden = !any && st.view !== 'flat';
      });
      count.textContent = n + ' of ' + rows.length + ' data sets shown' + (terms.length ? ' (subtotals are hidden while a filter is active)' : '');
    }
    heads.forEach(function (th) {
      th.querySelector('button').addEventListener('click', function () {
        if (st.key === th.dataset.sort) st.dir = -st.dir;
        else { st.key = th.dataset.sort; st.dir = th.dataset.type === 'num' ? -1 : 1; }
        place();
      });
    });
    input.addEventListener('input', function () { st.q = input.value; filter(); });
    document.querySelectorAll('#ds-view button').forEach(function (b) {
      b.addEventListener('click', function () {
        st.view = b.getAttribute('data-v');
        document.querySelectorAll('#ds-view button').forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        place(); filter();
      });
    });
    document.getElementById('ds-reset').addEventListener('click', function () {
      st.key = null; st.dir = 1; st.q = ''; input.value = '';
      bodies.forEach(function (tb) { fold(tb, false); });
      place(); filter();
    });
    function fold(tb, folded) {
      tb.classList.toggle('folded', folded);
      tb.querySelector('tr.group-row button').setAttribute('aria-expanded', folded ? 'false' : 'true');
    }
    bodies.forEach(function (tb) {
      tb.querySelector('tr.group-row button').addEventListener('click', function () { fold(tb, !tb.classList.contains('folded')); });
    });
    var foldBtn = document.getElementById('ds-fold');
    foldBtn.addEventListener('click', function () {
      var allFolded = bodies.every(function (tb) { return tb.classList.contains('folded'); });
      bodies.forEach(function (tb) { fold(tb, !allFolded); });
      foldBtn.textContent = allFolded ? 'Fold all groups' : 'Open all groups';
    });
    /* At the start the groups are folded: the group lines give the overview. */
    bodies.forEach(function (tb) { fold(tb, true); });
    foldBtn.textContent = 'Open all groups';
  })();

  /* ---------- decision cards: filter by area ---------- */
  (function () {
    var seg = document.getElementById('dec-area');
    if (!seg) return;
    var cards = document.querySelectorAll('#decisions .card');
    var status = document.getElementById('dec-count');
    seg.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-v'), n = 0;
        seg.querySelectorAll('button').forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        cards.forEach(function (c) { var ok = v === 'all' || c.getAttribute('data-area') === v; c.hidden = !ok; if (ok) n++; });
        status.textContent = n + ' of ' + cards.length + ' decisions shown';
      });
    });
    /* open or close all cards; a link to a card opens it */
    var all = document.getElementById('dec-open');
    if (all) all.addEventListener('click', function () {
      var open = all.getAttribute('aria-pressed') !== 'true';
      cards.forEach(function (c) { var d = c.querySelector('details'); if (d) d.open = open; });
      all.setAttribute('aria-pressed', open ? 'true' : 'false');
      all.textContent = open ? 'Close all cards' : 'Open all cards';
    });
    function openTarget() {
      var id = decodeURIComponent(location.hash.slice(1));
      if (!id) return;
      var el = document.getElementById(id);
      var d = el && el.querySelector && el.matches('.card') ? el.querySelector('details') : null;
      if (d) d.open = true;
    }
    window.addEventListener('hashchange', openTarget);
    openTarget();
  })();

  /* ---------- colour theme: follows the system; the buttons set it by hand ---------- */
  (function () {
    var seg = document.getElementById('theme');
    if (!seg) return;
    var root = document.documentElement;
    function apply(v, save) {
      if (v === 'light' || v === 'dark') root.setAttribute('data-theme', v); else { root.removeAttribute('data-theme'); v = 'auto'; }
      seg.querySelectorAll('button').forEach(function (o) { o.setAttribute('aria-pressed', o.getAttribute('data-v') === v ? 'true' : 'false'); });
      if (save) { try { if (v === 'auto') localStorage.removeItem('v3big-theme'); else localStorage.setItem('v3big-theme', v); } catch (e) { /* storage can be blocked */ } }
    }
    apply(root.getAttribute('data-theme') || 'auto', false);
    seg.querySelectorAll('button').forEach(function (b) { b.addEventListener('click', function () { apply(b.getAttribute('data-v'), true); }); });
  })();
})();
