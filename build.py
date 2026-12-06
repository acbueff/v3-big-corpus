#!/usr/bin/env python3
"""Build index.html from src/template.html, src/style.css, src/app.js and data/*.json.

Python standard library only. The output is one self-contained file (inline CSS, inline JavaScript, data as JSON).

    python3 build.py            write index.html
    python3 build.py --check    do not write; exit 1 if index.html is not up to date or a total does not agree

Each run prints the totals that it computes from data/catalogue.json next to the totals of the report.
"""
import html
import json
import math
import re
import sys
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'src'
DATA = ROOT / 'data'
OUT = ROOT / 'index.html'
PLAN_GROUPS = ['web', 'synth', 'pdf', 'code', 'maths', 'fmt', 'target']

ICON = {
    'done': '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.6l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'running': '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/></svg>',
    'waiting': '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    'not_needed': '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    'open': '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>',
}
ICON['decided'] = ICON['done']
GROUP_IN_TEXT = {'web': 'organic English web', 'synth': 'synthetic English web', 'pdf': 'English PDFs and academic', 'code': 'code',
                 'maths': 'maths', 'fmt': 'formatted data', 'target': 'target languages', 'other': 'not counted'}
LABEL_STATE = {
    'complete': ('done', 'Complete'),
    'rest_open': ('running', 'Small rest open'),
    'labels_in_progress': ('running', 'Labels in progress'),
}
# Status in data_v8 (data/selection.json): the colour class of the swatch. A text label is always next to the swatch.
STATE_WORD = {'done': 'Done', 'running': 'Running', 'waiting': 'Waiting', 'not_needed': 'Not needed', 'open': 'Open'}
STATUS_CLASS = {'in': 'f-s1', 'in_after': 'f-s3', 'candidate': 'f-s2', 'held': 'f-other', 'out': 'st-out', 'wait': 'st-wait'}


def esc(s):
    return html.escape(str(s), quote=True)


def fmt(x):
    """Three significant figures, as in the report: 2,284 | 91.7 | 5.00 | 0.70 | 0.053. Same rule as fmt() in app.js."""
    if x is None:
        return '–'
    a = abs(x)
    if a == 0:
        return '0'
    if a >= 99.95:
        return f'{x:,.0f}'
    if a >= 9.995:
        return f'{x:.1f}'
    if a >= 0.9995:
        return f'{x:.2f}'
    return f'{x:.{1 - math.floor(math.log10(a))}f}'


def fmt_gb(x):
    return f'{x:,.0f}' if abs(x) >= 9.95 else f'{x:.1f}'


def chip(state, text, wrap=False):
    return f'<span class="chip {esc(state)}{" wrap-ok" if wrap else ""}">{ICON[state]}{esc(text)}</span>'


def paras(items, cls=''):
    c = f' class="{cls}"' if cls else ''
    return '\n'.join(f'  <p{c}>{esc(t)}</p>' for t in items)


# --------------------------------------------------------------------------------------------- data

def load():
    return {p.stem: json.loads(p.read_text(encoding='utf-8')) for p in sorted(DATA.glob('*.json'))}


def counted(d):
    """Unique tokens of a data set for each group (a data set can feed two groups)."""
    return d['counted_in'] or {d['group']: d['tokens_unique_b']}


def compute(D):
    C, M = D['catalogue'], D['meta']
    ds = C['datasets']
    agg = {}
    for g in C['groups']:
        mine = [d for d in ds if d['group'] == g['key']]
        agg[g['key']] = {
            'n': len(mine), 'documents': sum(d['documents'] for d in mine), 'text_gb': sum(d['text_gb'] for d in mine),
            'collected_b': sum(d['tokens_collected_b'] for d in mine), 'unique_rows_b': sum(d['tokens_unique_b'] for d in mine),
            'unique_plan_b': sum(counted(d).get(g['key'], 0.0) for d in ds),
        }
    tot = {
        'datasets': len(ds),
        'datasets_october': sum(1 for d in ds if d['batch'] == 'October'),
        'datasets_november': sum(1 for d in ds if d['batch'] == 'November'),
        'documents': sum(d['documents'] for d in ds),
        'text_gb': sum(d['text_gb'] for d in ds),
        'collected_b': sum(d['tokens_collected_b'] for d in ds),
        'unique_all_b': sum(d['tokens_unique_b'] for d in ds),
        'unique_plan_b': sum(agg[g]['unique_plan_b'] for g in PLAN_GROUPS),
    }
    dclm = next(d for d in ds if d['id'] == M['dclm_dataset_id'])
    L = C['labels_october']
    others = [d for d in ds if d['group'] == 'other']
    values = {
        'goal_t': f"{M['goal_t']:g}", 'first_phase_t': f"{M['first_phase_t']:g}",
        'state_date': M['state_date'], 'catalogue_date': M['catalogue_date'],
        'datasets': tot['datasets'], 'datasets_october': tot['datasets_october'], 'datasets_november': tot['datasets_november'],
        'documents_b': f"{tot['documents'] / 1e9:.2f}", 'text_tb': f"{tot['text_gb'] / 1e3:.1f}",
        'tokens_collected_t': f"{tot['collected_b'] / 1e3:.2f}", 'unique_plan_groups_t': f"{tot['unique_plan_b'] / 1e3:.2f}",
        'unique_plan_groups_b': fmt(tot['unique_plan_b']), 'unique_all_b': fmt(tot['unique_all_b']),
        'unique_without_dclm_t': f"{(tot['unique_plan_b'] - dclm['tokens_unique_b']) / 1e3:.1f}",
        'not_counted': ' and '.join(f"{d['name']} ({fmt(d['tokens_unique_b'])} B)" for d in others),
        'labels_kept_b': f"{L['kept_documents'] / 1e9:.2f}",
        'labels_labelled_pct': f"{100 * L['with_propella_label'] / L['kept_documents']:.1f} %",
    }

    # First build of training streams (data/meta.json, first_build).
    B = M['first_build']
    values.update({
        'build_accepted': B['accepted'], 'build_streams': B['streams'], 'build_files': f"{B['files']:,}",
        'build_documents': f"{B['documents']:,}", 'build_documents_b': f"{B['documents'] / 1e9:.2f}",
        'build_tokens_t': f"{B['tokens'] / 1e12:.2f}", 'build_ids_checked': f"{B['identifiers_checked']:,}",
    })

    # Dynaword collections (data/dynaword.json): totals of the measured overlap.
    W = D['dynaword']['collections']
    dw = {k: sum(c[k] for c in W) for k in ('measured_b', 'held_b', 'new_b', 'new_forum_b', 'undecided_b')}
    dw['new_other_b'] = dw['new_b'] - dw['new_forum_b']
    col = {c['key']: c for c in W}
    values.update({
        'dw_measured_b': f"{dw['measured_b']:.1f}", 'dw_held_b': f"{dw['held_b']:.1f}", 'dw_new_b': f"{dw['new_b']:.1f}",
        'dw_forum_b': f"{dw['new_forum_b']:.1f}", 'dw_new_other_b': f"{dw['new_other_b']:.1f}", 'dw_undecided_b': f"{dw['undecided_b']:.1f}",
        'fao_new': dw_tok(col['faroese']['new_b']), 'isl_new': dw_tok(col['icelandic']['new_b']),
        'isl_new_other': dw_tok(col['icelandic']['new_b'] - col['icelandic']['new_forum_b']),
        'isl_forum': dw_tok(col['icelandic']['new_forum_b']), 'swe_forum': dw_tok(col['swedish']['new_forum_b']),
        'swe_new': dw_tok(col['swedish']['new_b']), 'nld_new': dw_tok(col['dutch']['new_b']),
        'nor_held_pct': f"{100 * col['norwegian']['held_b'] / col['norwegian']['measured_b']:.0f}",
    })

    # What goes into data_v8 (data/selection.json): the tokens of each row come from the data set table.
    S = D['selection']
    by_id = {d['id']: d for d in ds}

    def sel_tokens(spec):
        if 'datasets' in spec:
            return sum(by_id[i]['tokens_unique_b'] for i in spec['datasets'])
        if 'group' in spec:
            return sum(counted(d).get(spec['group'], 0.0) for d in ds)
        return {'new_other': dw['new_other_b'], 'new_forum': dw['new_forum_b'], 'held': dw['held_b']}[spec['dynaword']]

    rows = [dict(r, tokens_b=sel_tokens(r['tokens'])) for r in S['rows']]
    new_rows = [dict(r, tokens_b=sel_tokens(r['tokens'])) for r in S['new_rows']]
    by_status = {k: sum(r['tokens_b'] for r in rows if r['status'] == k) for k in S['bar_statuses']}
    code = next(g for g in C['groups'] if g['key'] == 'code')
    tot['dynaword'] = dw
    tot['selection'] = {'rows': rows, 'new_rows': new_rows, 'by_status': by_status, 'pool_b': sum(by_status.values())}
    values.update({f'sel_{k}_t': f'{v / 1e3:.2f}' for k, v in by_status.items()})
    values.update({'sel_pool_t': f"{tot['selection']['pool_b'] / 1e3:.2f}", 'code_ratio': f"{code['unique_b'] / code['need_goal_b']:.1f}"})
    return agg, tot, values


def check_totals(D, agg, tot):
    """Compare the totals computed from the data sets with the totals of the report. Returns the list of mismatches."""
    R = D['catalogue']['report_totals']
    rows = [
        ('data sets', tot['datasets'], R['datasets'], 0),
        ('data sets, October', tot['datasets_october'], R['datasets_october'], 0),
        ('data sets, November', tot['datasets_november'], R['datasets_november'], 0),
        ('documents (B)', tot['documents'] / 1e9, R['documents_b'], 2),
        ('text (TB)', tot['text_gb'] / 1e3, R['text_tb'], 1),
        ('tokens collected (T)', tot['collected_b'] / 1e3, R['tokens_collected_t'], 2),
        ('unique tokens, seven plan groups (T)', tot['unique_plan_b'] / 1e3, R['unique_plan_groups_t'], 2),
        ('unique tokens, all data sets (B)', tot['unique_all_b'], R['unique_all_b'], 0),
    ]
    bad = []
    print(f"{'total':40s} {'computed':>12s} {'report':>12s}")
    for name, got, want, nd in rows:
        ok = round(got, nd) == round(want, nd)
        print(f"{name:40s} {got:12.{nd}f} {want:12.{nd}f}  {'ok' if ok else 'MISMATCH'}")
        if not ok:
            bad.append(name)
    for g in D['catalogue']['groups']:
        if abs(agg[g['key']]['unique_plan_b'] - g['unique_b']) > 0.05:
            print(f"group {g['key']}: unique tokens of the rows {agg[g['key']]['unique_plan_b']:.2f} B, group line {g['unique_b']:.2f} B  MISMATCH")
            bad.append('group ' + g['key'])
    bad += check_selection(D, tot)
    return bad


def check_selection(D, tot):
    """The rows of data/selection.json must cover each data set of the pool exactly one time, and the Dynaword numbers must add up."""
    S, ds, bad = D['selection'], D['catalogue']['datasets'], []
    ids = [i for r in S['rows'] for i in r['tokens'].get('datasets', [])]
    groups = [r['tokens']['group'] for r in S['rows'] if 'group' in r['tokens']]
    for d in ds:
        covered = ids.count(d['id']) * d['tokens_unique_b'] + sum(counted(d).get(g, 0.0) for g in groups)
        if abs(covered - d['tokens_unique_b']) > 0.001:
            print(f"selection: data set {d['id']} is covered with {covered:.3f} B of {d['tokens_unique_b']:.3f} B  MISMATCH")
            bad.append('selection ' + d['id'])
    unknown = sorted(set(ids) - {d['id'] for d in ds})
    if unknown:
        print('selection: unknown data set ids', unknown)
        bad.append('selection ids')
    pool = tot['selection']['pool_b']
    ok = abs(pool - tot['unique_all_b']) < 0.05
    print(f"{'selection rows, pool (B)':40s} {pool:12.0f} {tot['unique_all_b']:12.0f}  {'ok' if ok else 'MISMATCH'}")
    if not ok:
        bad.append('selection pool')
    cards = {c['id'] for c in D['decisions']['cards']}
    rules = {r['key'] for r in D['pipeline']['rules']}
    for r in S['rows'] + S['new_rows'] + S['cross']:
        if r['status'] not in S['statuses'] or set(r.get('decisions', [])) - cards or (r.get('rule') and r['rule'] not in rules):
            print('selection: unknown status, decision or rule in the row', r['name'])
            bad.append('selection row')
    for c in D['dynaword']['collections']:
        if abs(c['held_b'] + c['new_b'] - c['measured_b']) > 0.0015 or c['new_forum_b'] > c['new_b'] or c['undecided_b'] > c['new_b']:
            print(f"dynaword: {c['language']}: held + new is not the measured number  MISMATCH")
            bad.append('dynaword ' + c['key'])
    return bad


def public_scan(text):
    """Simple guard for a public page: e-mail addresses, absolute file paths, long digit runs outside the data block."""
    body = re.sub(r'<style>.*?</style>|<script.*?</script>', '', text, flags=re.S)
    hits = []
    for name, pat in (('e-mail address', r'[\w.+-]+@[\w-]+\.[\w.]+'), ('absolute path', r'(?<![\w<:.])/(?:p|e|home|tmp|scratch)/[\w./-]+'),
                      ('digit run of 6 or more', r'(?<![\d,.#])\d{6,}(?![\d,.])')):
        for m in re.finditer(pat, body):
            hits.append(f'{name}: {m.group(0)}')
    return hits


# --------------------------------------------------------------------------------------------- sections

def render_intro(D, values):
    return paras([t.format_map(values) for t in D['meta']['intro']])


def render_terms(D):
    out = ['      <dl class="terms">']
    for term, meaning in D['meta']['terms']:
        out.append(f'        <dt>{esc(term)}</dt><dd>{esc(meaning)}</dd>')
    out.append('      </dl>')
    return '\n'.join(out)


def render_tiles(D, tot, values):
    M = D['meta']
    B = M['first_build']
    tiles = [
        (str(tot['datasets']), '', 'data sets in the pool', f"{tot['datasets_october']} collected in October, {tot['datasets_november']} in November"),
        (values['documents_b'], 'B', 'documents', 'as collected'),
        (values['text_tb'], 'TB', 'of text', 'UTF-8, as collected'),
        (values['tokens_collected_t'], 'T', 'tokens as collected', 'before the removal of duplicates'),
        (values['unique_plan_groups_t'], 'T', 'unique tokens in the seven groups of the plan',
         f"goal: supply for {values['goal_t']} T; {values['unique_without_dclm_t']} T without the DCLM web text"),
        (values['build_tokens_t'], 'T', 'tokens in the first build of training streams',
         f"{B['streams']} streams, {values['build_documents_b']} B documents; accepted on {B['accepted']}"),
    ]
    out = ['  <ul class="tiles">']
    for v, u, label, detail in tiles:
        unit = f'<span class="u">{esc(u)}</span>' if u else ''
        out.append(f'    <li class="tile"><div class="v">{esc(v)}{unit}</div><div class="l">{esc(label)}</div><div class="d">{esc(detail)}</div></li>')
    out.append('  </ul>')
    out.append(f'  <p class="note">{esc(B["note"].format_map(values))}</p>')
    return '\n'.join(out)


def render_group_buttons(D):
    short = {'web': 'Web, organic', 'synth': 'Web, synthetic', 'pdf': 'PDFs and academic', 'code': 'Code', 'maths': 'Maths',
             'fmt': 'Formatted', 'target': 'Target languages', 'other': 'Not counted'}
    out = ['            <button type="button" data-v="all" aria-pressed="true">All</button>']
    for g in D['catalogue']['groups']:
        out.append(f'            <button type="button" data-v="{esc(g["key"])}" aria-pressed="false">{esc(short.get(g["key"], g["name"]))}</button>')
    return '\n'.join(out)


COLS = [
    ('name', 'text', 'Data set', ''),
    ('publisher', 'text', 'Publisher or origin', ''),
    ('kind', 'text', 'Kind', ''),
    ('languages', 'text', 'Languages', ''),
    ('docs', 'num', 'Documents (M)', 'num'),
    ('text', 'num', 'Text (GB)', 'num'),
    ('collected', 'num', 'Tokens collected (B)', 'num'),
    ('unique', 'num', 'Unique tokens (B)', 'num'),
    ('licence', 'text', 'Licence or terms, as stated', ''),
    ('labels', 'text', 'Batch and labels', ''),
]


def render_dataset_table(D, agg, tot):
    C = D['catalogue']
    out = [f'  <p class="tcap" id="ds-caption">Table 1. The {tot["datasets"]} data sets of the pool, state of {esc(C["state"])}. '
           'Documents in M (million), text in GB, tokens in B (billion). Select a column header to sort.</p>',
           '  <div class="tablewrap" role="region" aria-labelledby="ds-caption" tabindex="0">',
           '  <table class="ds" id="ds" aria-labelledby="ds-caption">',
           '    <colgroup>' + ''.join(f'<col class="c-{c[0]}">' for c in COLS) + '</colgroup>',
           '    <thead><tr>']
    for key, typ, label, cls in COLS:
        c = f' class="{cls}"' if cls else ''
        out.append(f'      <th scope="col" data-sort="{key}" data-type="{typ}"{c}><button type="button">{esc(label)}<span class="arr" aria-hidden="true"></span></button></th>')
    out.append('    </tr></thead>')
    idx = 0
    for g in C['groups']:
        a = agg[g['key']]
        k = g['key']
        if k in PLAN_GROUPS:
            ratio = g['unique_b'] / g['need_goal_b']
            meta = (f"{a['n']} data sets · counted for the plan: {fmt(g['unique_b'])} B unique tokens · "
                    f"need at {D['meta']['goal_t']:g} T: {fmt(g['need_goal_b'])} B ({ratio:.1f}× covered) · share in the plan: {g['plan_share_pct']} %")
        else:
            meta = f"{a['n']} data sets · {fmt(g['unique_b'])} B unique tokens · not in the supply of the plan"
        out.append(f'    <tbody class="grp" data-group="{esc(k)}">')
        out.append(f'      <tr class="group-row"><th colspan="{len(COLS)}" scope="rowgroup"><div class="gwrap">'
                   f'<button type="button" aria-expanded="true"><span class="chev" aria-hidden="true">▾</span>'
                   f'<span class="dot f-{esc(k)}" aria-hidden="true"></span>{esc(g["name"])}</button>'
                   f'<span class="gmeta">{esc(meta)}</span></div></th></tr>')
        for d in [x for x in C['datasets'] if x['group'] == k]:
            st, st_text = LABEL_STATE[d['labels']]
            note = d['note']
            if d['counted_in']:
                parts = ', '.join(f"{fmt(v)} B {GROUP_IN_TEXT[gk]}" for gk, v in d['counted_in'].items())
                note = (note + ' ' if note else '') + f'Split of the unique tokens: {parts}.'
            docs_m = d['documents'] / 1e6
            attrs = {
                'idx': idx, 'group': k, 'name': d['name'], 'publisher': d['publisher'], 'kind': d['kind'], 'languages': d['languages'],
                'docs': f'{docs_m:.6f}', 'text': d['text_gb'], 'collected': d['tokens_collected_b'], 'unique': d['tokens_unique_b'],
                'licence': d['licence'], 'labels': d['batch'] + ' ' + st_text,
            }
            a_html = ' '.join(f'data-{n}="{esc(v)}"' for n, v in attrs.items())
            note_html = f'<span class="ds-note">{esc(note)}</span>' if note else ''
            out.append(f'      <tr class="ds-row" {a_html}>')
            out.append(f'        <th scope="row"><span class="ds-name">{esc(d["name"])}</span>{note_html}'
                       f'<span class="gtag"><span class="dot f-{esc(k)}" aria-hidden="true"></span>{esc(g["name"])}</span></th>')
            out.append(f'        <td class="pub">{esc(d["publisher"])}</td><td>{esc(d["kind"])}</td><td class="lang">{esc(d["languages"])}</td>')
            out.append(f'        <td class="num">{fmt(docs_m)}</td><td class="num">{fmt_gb(d["text_gb"])}</td>'
                       f'<td class="num">{fmt(d["tokens_collected_b"])}</td><td class="num">{fmt(d["tokens_unique_b"])}</td>')
            out.append(f'        <td class="lic">{esc(d["licence"])}</td><td class="lab">{esc(d["batch"])}<br>{chip(st, st_text, True)}</td>')
            out.append('      </tr>')
            idx += 1
        out.append(f'      <tr class="sub-row"><th scope="row">Subtotal: {esc(g["name"])}</th><td></td><td></td><td></td>'
                   f'<td class="num">{fmt(a["documents"] / 1e6)}</td><td class="num">{fmt_gb(a["text_gb"])}</td>'
                   f'<td class="num">{fmt(a["collected_b"])}</td><td class="num">{fmt(a["unique_rows_b"])}</td><td></td><td></td></tr>')
        out.append('    </tbody>')
    out.append('    <tbody id="ds-flat" hidden></tbody>')
    out.append(f'    <tfoot><tr><th scope="row">Total: {tot["datasets"]} data sets</th><td></td><td></td><td></td>'
               f'<td class="num">{fmt(tot["documents"] / 1e6)}</td><td class="num">{fmt_gb(tot["text_gb"])}</td>'
               f'<td class="num">{fmt(tot["collected_b"])}</td><td class="num">{fmt(tot["unique_all_b"])}</td><td></td><td></td></tr></tfoot>')
    out.append('  </table>')
    out.append('  </div>')
    return '\n'.join(out)


def render_datasets_notes(D, values):
    C, M = D['catalogue'], D['meta']
    out = [paras([t.format_map(values) for t in M['texts']['datasets_notes']] + [M['licence_note']], 'note')]
    out.append('  <details class="fold">')
    out.append('    <summary>Downloaded or known, but not processed</summary>')
    out.append('    <div class="fold-body"><p class="tcap" id="np-caption">Sources that are not in the pool. The token numbers are estimates or numbers of the publishers.</p>')
    out.append('    <div class="tablewrap"><table class="plain" aria-labelledby="np-caption">')
    out.append('      <thead><tr><th scope="col">Source</th><th scope="col">State</th><th scope="col">Reason</th></tr></thead><tbody>')
    for r in C['not_processed']:
        out.append(f'      <tr><th scope="row">{esc(r["what"])}</th><td>{esc(r["state"])}</td><td>{esc(r["reason"])}</td></tr>')
    out.append('    </tbody></table></div></div>')
    out.append('  </details>')
    return '\n'.join(out)


def dw_card(x):
    """Token count of a data set card (Llama 3 tokens), with the digits of the card."""
    return f'{x * 1000:.2f} M' if x < 1 else f'{x:.2f} B'


def dw_docs(x):
    return f'{round(x * 1e6):,}' if x < 1 else f'{x:.2f} M'


def dw_tok(b):
    """Measured tokens (project tokenizer): below 0.1 B in M, else in B with three decimals. Same rule as dwTok() in app.js."""
    return f'{b * 1000:.0f} M' if b < 0.1 else f'{b:.3f} B'


def chart_figure(fid, title, sub, controls=''):
    """The skeleton of a chart card. app.js fills the legend, the plot, the note and the table."""
    return '\n'.join([
        f'  <figure class="chart" id="{fid}">',
        f'    <figcaption><h3>{esc(title)}</h3><p>{esc(sub)}</p></figcaption>',
        controls,
        '    <ul class="legend"></ul>',
        '    <div class="plot"></div>',
        '    <div class="chart-foot">',
        '      <p class="note chart-note"></p>',
        f'      <button type="button" class="btn alt-btn" aria-expanded="false" aria-controls="alt-{fid}">Show the numbers as a table</button>',
        '    </div>',
        f'    <div class="alt" id="alt-{fid}" hidden></div>',
        '  </figure>'])


def render_dynaword(D, tot, values):
    W = D['dynaword']
    dw = tot['dynaword']
    controls = '\n'.join([
        '    <div class="ctl">',
        '      <div class="ctl-item"><span class="ctl-label" id="l-dw-mode">Show</span>',
        '        <div class="seg" data-ctl="mode" role="group" aria-labelledby="l-dw-mode">',
        '          <button type="button" data-v="tokens" aria-pressed="true">Tokens</button>',
        '          <button type="button" data-v="share" aria-pressed="false">Share of each collection</button>',
        '        </div>',
        '      </div>',
        '    </div>'])
    out = [f'  <p class="lead">{esc(W["lead"])}</p>',
           f'  <div class="callout"><p><strong>{esc(W["reading"].format_map(values))}</strong></p>'
           f'<p>{esc(W["totals_text"].format_map(values))}</p></div>',
           f'  <p class="lead">{esc(W["state_text"])} {esc(W["method"])}</p>',
           f'  <div class="callout"><p><strong>{esc(W["limits_title"])}</strong></p>'
           '<ul>' + ''.join(f'<li>{esc(x.format_map(values))}</li>' for x in W['limits']) + '</ul></div>',
           chart_figure('chart-dynaword', 'Dynaword collections: text flagged as held against text not found in the pool',
                        f'Tokens of the project tokenizer, provisional measure of {W["state"]}. Forum posts and blogs are shown apart: the measure cannot decide short posts.', controls),
           f'  <p class="tcap" id="dw-caption">Table 2. Dynaword collections: provisional measure of the overlap with the text of the pool, state of {esc(W["state"])}. '
           f'Publisher: {esc(W["publisher"])}.</p>',
           '  <div class="tablewrap" role="region" aria-labelledby="dw-caption" tabindex="0"><table class="plain dwt" aria-labelledby="dw-caption">',
           '    <thead><tr><th scope="col">Collection</th><th scope="col" class="num">Documents</th>'
           '<th scope="col" class="num">Tokens measured (project tokenizer)</th><th scope="col" class="num">Flagged as held text</th>'
           '<th scope="col" class="num">Not found in the pool (upper limit of the new text)</th>'
           '<th scope="col" class="num">Of it: in short documents, not decided</th><th scope="col">Of the text not found</th>'
           '<th scope="col" class="num">Card of the publisher: tokens (Llama 3)</th><th scope="col">Propella labels of the publisher</th></tr></thead>',
           '    <tbody>']
    for c in W['collections']:
        cov = f' ({esc(c["coverage"])})' if c['coverage'] else ''
        out.append(f'      <tr><th scope="row">{esc(c["language"])}{cov}</th><td class="num">{dw_docs(c["documents_m"])}</td>'
                   f'<td class="num">{dw_tok(c["measured_b"])}</td>'
                   f'<td class="num">{dw_tok(c["held_b"])} ({100 * c["held_b"] / c["measured_b"]:.0f} %)</td>'
                   f'<td class="num">{dw_tok(c["new_b"])}</td><td class="num">{dw_tok(c["undecided_b"])}</td><td class="why">{esc(c["new_parts"])}</td>'
                   f'<td class="num">{dw_card(c["card_tokens_b"])}</td><td>{esc(c["publisher_labels"])}</td></tr>')
    out.append(f'      <tr class="sum"><th scope="row">All five collections</th><td></td><td class="num">{values["dw_measured_b"]} B</td>'
               f'<td class="num">{values["dw_held_b"]} B ({100 * dw["held_b"] / dw["measured_b"]:.0f} %)</td><td class="num">{values["dw_new_b"]} B</td><td class="num">{values["dw_undecided_b"]} B</td>'
               f'<td class="why">Forum posts and blogs {values["dw_forum_b"]} B; other text {values["dw_new_other_b"]} B.</td><td></td><td></td></tr>')
    out.append('    </tbody></table></div>')
    out.append(f'  <p class="note">{esc(W["token_note"])}</p>')
    out.append('  <p class="note">Other Dynaword collections of the publisher: ' + ' '.join(
        f'<b>{esc(o["language"])}</b> ({dw_card(o["card_tokens_b"])} Llama 3 tokens on the card): {esc(o["state"])}. {esc(o["reason"])}' for o in W['others']) + '</p>')
    out.append('  <details class="fold">')
    out.append('    <summary>Licences of the five collections, as stated</summary>')
    out.append('    <div class="fold-body"><p class="tcap" id="dwl-caption">Licences by tokens, from the data set cards and data sheets of the publisher (Llama 3 tokens).</p>')
    out.append('    <div class="tablewrap"><table class="plain" aria-labelledby="dwl-caption">')
    out.append('      <thead><tr><th scope="col">Collection</th><th scope="col">Repository</th><th scope="col">Licences, as stated</th></tr></thead><tbody>')
    for c in W['collections']:
        out.append(f'      <tr><th scope="row">{esc(c["language"])}</th><td><code>{esc(c["repository"])}</code></td><td>{esc(c["licences"])}</td></tr>')
    out.append('    </tbody></table></div>')
    out.append(f'    <p class="note">{esc(W["licence_note"])}</p></div>')
    out.append('  </details>')
    out.append(f'  <p class="note">{esc(W["open_steps"])} Decisions of 6 December 2026: ' + ' '.join(esc(x) for x in W['open'])
               + ' The cards are in the section <a href="#decisions">Decisions</a>.</p>')
    return '\n'.join(out)


def phase_state(states):
    """State of a phase from the states of its steps (data/state.json, phases)."""
    live = [x for x in states if x != 'not_needed']
    if not live:
        return 'not_needed'
    if all(x == 'done' for x in live):
        return 'done'
    if not any(x in ('done', 'running') for x in live):
        return 'waiting'
    return 'running'


def first_sentence(t):
    m = re.match(r'(.+?[.!?])(?=\s+[A-Z"(]|$)', t, flags=re.S)
    return m.group(1) if m else t


def seg_control(fid, key, label, buttons):
    b = ''.join(f'<button type="button" data-v="{esc(v)}" aria-pressed="{"true" if i == 0 else "false"}">{esc(t)}</button>'
                for i, (v, t) in enumerate(buttons))
    return (f'    <div class="ctl"><div class="ctl-item"><span class="ctl-label" id="l-{fid}-{key}">{esc(label)}</span>'
            f'<div class="seg" data-ctl="{key}" role="group" aria-labelledby="l-{fid}-{key}">{b}</div></div></div>')


def render_state(D, tot, values):
    """The section "State of the data": status cards, what a training run waits for, news, the track of each batch, one chart."""
    S, P = D['state'], D['processing']

    def f(t):
        return esc(t.format_map(values))
    out = [f'  <p class="lead">{f(S["lead"])}</p>', '  <ul class="scards">']
    for c in S['cards']:
        unit = f'<span class="u">{esc(c["unit"])}</span>' if c['unit'] else ''
        out.append(f'    <li class="scard s-{esc(c["state"])}">{chip(c["state"], STATE_WORD[c["state"]])}'
                   f'<div class="v">{f(c["value"])}{unit}</div><div class="l">{f(c["label"])}</div><p class="d">{f(c["text"])}</p></li>')
    out.append('  </ul>')
    out.append('  <div class="two-col">')
    out.append(f'    <div class="panel"><h3>{f(S["ready_title"])}</h3><ul class="checks">')
    for r in S['ready']:
        out.append(f'      <li>{chip(r["state"], STATE_WORD[r["state"]])}<span><span class="cn">{f(r["name"])}</span>'
                   f'<span class="ct">{f(r["text"])}</span></span></li>')
    out.append(f'    </ul><p class="note">{f(S["ready_note"])}</p></div>')
    out.append(f'    <div class="panel"><h3>{f(S["news_title"])}</h3><ul class="news">' + ''.join(f'<li>{f(x)}</li>' for x in S['news']) + '</ul></div>')
    out.append('  </div>')
    # the track: one row for each batch, one column for each phase
    steps = {x['name']: x for x in P['steps']}
    used = [n for ph in S['phases'] for n in ph['steps']]
    if sorted(used) != sorted(steps):
        raise SystemExit('data/state.json: the phases must name each step of data/processing.json exactly one time')
    out.append(f'  <h3 class="h-sub" id="track-h">{f(S["track_title"])}</h3>')
    out.append(f'  <p class="note">{f(S["track_lead"])}</p>')
    out.append('  <ul class="keylist">' + ''.join(
        f'<li><span class="dot {k}" aria-hidden="true"></span>{esc(STATE_WORD[k])}</li>' for k in ('done', 'running', 'waiting', 'not_needed')) + '</ul>')
    out.append('  <div class="tablewrap" role="region" aria-labelledby="track-h" tabindex="0"><table class="plain track" role="table" aria-labelledby="track-h">')
    out.append('    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Batch of sources</th>' + ''.join(
        f'<th scope="col" role="columnheader">{i}. {esc(ph["name"])}</th>' for i, ph in enumerate(S['phases'], 1))
        + '<th scope="col" role="columnheader">Result</th></tr></thead>')
    out.append('    <tbody role="rowgroup">')
    for b in P['batches']:
        cells = ''
        for i, ph in enumerate(S['phases'], 1):
            st = [steps[n]['cells'][b['key']]['state'] for n in ph['steps']]
            agg = phase_state(st)
            live = [x for x in st if x != 'not_needed']
            ndone = sum(1 for x in live if x == 'done')
            dots = ''.join(f'<span class="dot {x}" title="{esc(n)}: {esc(STATE_WORD[x])}"></span>' for n, x in zip(ph['steps'], st))
            more = f'<span class="tr-count">{ndone} of {len(live)} steps complete</span>' if len(live) > 1 else ''
            if agg == 'running':
                openn = [n for n, x in zip(ph['steps'], st) if x in ('running', 'waiting')]
                more += f'<span class="tr-open">Open: {esc(", ".join(openn))}</span>'
            cells += (f'<td role="cell" data-phase="{i}. {esc(ph["name"])}">{chip(agg, STATE_WORD[agg])}'
                      f'<span class="dots" aria-hidden="true">{dots}</span>{more}</td>')
        out.append(f'      <tr role="row"><th scope="row" role="rowheader">{esc(b["name"])}<span class="bd">{esc(b["detail"])}</span></th>{cells}'
                   f'<td role="cell" class="tr-res" data-phase="Result">{f(S["track_result"][b["key"]])}</td></tr>')
    out.append('    </tbody></table></div>')
    out.append('  <p class="note">The notes for each step are in Table 3, in the section <a href="#processing">Processing state</a>.</p>')
    X = S['state_chart']
    out.append(chart_figure('chart-state', X['title'], X['sub'].format_map(values),
                            seg_control('chart-state', 'mode', 'Show', [('tokens', 'Tokens'), ('share', 'Share of each group')])))
    return '\n'.join(out)


def render_native_chart(D, values):
    X = D['state']['native_chart']
    return chart_figure('chart-native', X['title'], X['sub'].format_map(values))


def state_groups(D, tot):
    """Unique tokens of each group by state: in the accepted build, collected in October and not in the build, collected in November."""
    C, B = D['catalogue'], D['state']['build_by_group_b']
    rows = []
    for g in C['groups']:
        k = g['key']
        octo = sum(counted(d).get(k, 0.0) for d in C['datasets'] if d['batch'] == 'October')
        nov = sum(counted(d).get(k, 0.0) for d in C['datasets'] if d['batch'] == 'November')
        build = B.get(k, 0.0)
        if build > octo + 0.5:
            raise SystemExit(f'data/state.json: the build holds more tokens of the group {k} than the October sources')
        rows.append({'key': k, 'name': g['name'], 'build_b': build, 'october_rest_b': round(octo - build, 3), 'november_b': round(nov, 3)})
    if abs(sum(B.values()) - D['meta']['first_build']['tokens'] / 1e9) > 0.01:
        raise SystemExit('data/state.json: build_by_group_b does not add up to the tokens of the first build')
    return rows



def status_tag(S, key):
    return f'<span class="st"><span class="sw {STATUS_CLASS[key]}" aria-hidden="true"></span>{esc(S["statuses"][key]["label"])}</span>'


def render_selection(D, tot, values):
    S, sel = D['selection'], tot['selection']
    rule_no = {r['key']: (i, r['short']) for i, r in enumerate(D['pipeline']['rules'], 1)}

    def links(r):
        parts = [f'<a href="#decision-{esc(i)}">{esc(i)}</a>' for i in r.get('decisions', [])]
        if r.get('rule'):
            n, short = rule_no[r['rule']]
            parts.append(f'<a href="#rule-{esc(r["rule"])}">Rule {n}: {esc(short.lower())}</a>')
        return ', '.join(parts) if parts else '–'

    out = [paras([t.format_map(values) for t in S['lead']], 'lead'), '  <ul class="keylist col">']
    for k, v in S['statuses'].items():
        out.append(f'    <li>{status_tag(S, k)} {esc(v["meaning"])}</li>')
    out.append('  </ul>')
    out.append(chart_figure('chart-selection', 'The pool by proposed status in data_v8',
                            f'Unique tokens of the {tot["datasets"]} data sets of the pool, before the rules that remove documents.'))
    out.append(f'  <div class="callout"><p><strong>{esc(S["reading"].format_map(values))}</strong></p><p>{esc(S["caveat"])}</p></div>')
    out.append(f'  <p class="tcap" id="sel-caption">Table 4. Parts of the pool and their proposed status in data_v8, state of {esc(S["state"])}. Unique tokens in B (billion).</p>')
    # The ARIA roles keep the table structure for screen readers when the rows are stacked on a narrow screen.
    def row4(r):
        return (f'      <tr role="row"><th scope="row" role="rowheader">{esc(r["name"])}</th><td role="cell">{status_tag(S, r["status"])}</td>'
                f'<td role="cell" class="num" data-label="Unique tokens (B)">{fmt(r["tokens_b"])}</td>'
                f'<td role="cell">{esc(r["note"].format_map(values))}</td><td role="cell" data-label="Decision or rule">{links(r)}</td></tr>')

    out.append('  <div class="tablewrap" role="region" aria-labelledby="sel-caption" tabindex="0"><table class="plain sel" role="table" aria-labelledby="sel-caption">')
    out.append('    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Part of the pool</th>'
               '<th scope="col" role="columnheader">Proposed status in data_v8</th><th scope="col" role="columnheader" class="num">Unique tokens (B)</th>'
               '<th scope="col" role="columnheader">What is settled, what is open</th><th scope="col" role="columnheader">Decision or rule</th></tr></thead>')
    out.append('    <tbody role="rowgroup">')
    out += [row4(r) for r in sel['rows']]
    out.append(f'      <tr role="row" class="sum"><th scope="row" role="rowheader">The pool: {tot["datasets"]} data sets</th><td role="cell"></td>'
               f'<td role="cell" class="num" data-label="Unique tokens (B)">{fmt(sel["pool_b"])}</td><td role="cell"></td><td role="cell"></td></tr>')
    out.append(f'      <tr role="row" class="sep"><th scope="row" role="rowheader" colspan="5">{esc(S["new_rows_note"])}</th></tr>')
    out += [row4(r) for r in sel['new_rows']]
    out.append('    </tbody></table></div>')
    out.append(f'  <p class="tcap" id="cross-caption">Table 5. Rules that apply to the documents of all sources, state of {esc(S["state"])}.</p>')
    out.append('  <div class="tablewrap" role="region" aria-labelledby="cross-caption" tabindex="0"><table class="plain sel" role="table" aria-labelledby="cross-caption">')
    out.append('    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Documents</th><th scope="col" role="columnheader">Status in data_v8</th>'
               '<th scope="col" role="columnheader">Details</th><th scope="col" role="columnheader">Rule</th></tr></thead>')
    out.append('    <tbody role="rowgroup">')
    for r in S['cross']:
        out.append(f'      <tr role="row"><th scope="row" role="rowheader">{esc(r["name"])}</th><td role="cell">{status_tag(S, r["status"])}</td>'
                   f'<td role="cell">{esc(r["text"].format_map(values))}</td><td role="cell" data-label="Rule">{links(r)}</td></tr>')
    out.append('    </tbody></table></div>')
    out.append('  <p class="lead" style="margin-top:14px">The decisions of 6 December 2026 are in the next section. Each card has a link for feedback.</p>')
    return '\n'.join(out)


def render_processing(D, values):
    P = D['processing']
    out = ['  <p class="lead">Each row is one step. Each column is one batch of sources. Each cell gives the state as a word, and a short note.</p>',
           f'  <div class="callout"><p>{esc(P["gpu_note"])}</p></div>',
           '  <ul class="keylist">']
    for k, v in P['states'].items():
        out.append(f'    <li>{chip(k, v["label"])} {esc(v["meaning"])}</li>')
    out.append('  </ul>')
    out.append(f'  <p class="tcap" id="pr-caption">Table 3. Processing steps against the three batches of sources, state of {esc(P["state"])}.</p>')
    # The ARIA roles keep the table structure for screen readers when the rows are stacked on a narrow screen.
    out.append('  <div class="tablewrap" role="region" aria-labelledby="pr-caption" tabindex="0"><table class="plain matrix" role="table" aria-labelledby="pr-caption">')
    out.append('    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Step</th>' + ''.join(
        f'<th scope="col" role="columnheader">{esc(b["name"])}<span class="bd">{esc(b["detail"])}</span></th>' for b in P['batches']) + '</tr></thead>')
    out.append('    <tbody role="rowgroup">')
    for i, s in enumerate(P['steps'], 1):
        cells = ''
        for b in P['batches']:
            c = s['cells'][b['key']]
            cells += (f'<td role="cell" data-batch="{esc(b["name"])}">{chip(c["state"], P["states"][c["state"]]["label"])}'
                      f'<span class="cell-note">{esc(c["note"].format_map(values))}</span></td>')
        out.append(f'      <tr role="row"><th scope="row" role="rowheader">{i}. {esc(s["name"])}<span class="what">{esc(s["what"])}</span></th>{cells}</tr>')
    out.append('    </tbody></table></div>')
    out.append(f'  <p class="note">{esc(P["note"])}</p>')
    return '\n'.join(out)


def render_pipeline(D):
    P = D['pipeline']
    out = [f'  <p class="lead">{esc(P["lead"])}</p>',
           '  <ol class="flow" aria-label="Order of the rules">',
           f'    <li class="io"><span class="fn">{esc(P["input"]["name"])}</span><span class="fd">{esc(P["input"]["detail"])}</span></li>']
    for i, r in enumerate(P['rules'], 1):
        word = 'decided' if r['state'] == 'decided' else 'open'
        out.append(f'    <li><a href="#rule-{esc(r["key"])}"><span class="fn">{i}. {esc(r["short"])}</span>'
                   f'<span class="fs {word}">{ICON[word]}{word.capitalize()}</span></a></li>')
        if r['key'] == 'quality':
            out.append(f'    <li class="io"><span class="fn">{esc(P["output"]["name"])}</span><span class="fd">{esc(P["output"]["detail"])}</span></li>')
    out.append('  </ol>')
    out.append('  <ul class="rules">')
    for i, r in enumerate(P['rules'], 1):
        word = 'decided' if r['state'] == 'decided' else 'open'
        out.append(f'    <li class="rule" id="rule-{esc(r["key"])}">')
        out.append(f'      <div class="rh"><h3>{i}. {esc(r["name"])}</h3></div>')
        out.append(f'      <div class="rh">{chip(word, r["state_text"], True)}<span class="rn">Decision {esc(r["ids"])}</span></div>')
        out.append('      <ul>' + ''.join(f'<li>{esc(x)}</li>' for x in r['rule']) + '</ul>')
        if r['numbers']:
            out.append(f'      <p class="rnum"><b>Numbers:</b> {esc(r["numbers"])}</p>')
        if r['open']:
            out.append(f'      <p class="ropen"><b>Open:</b> {esc(r["open"])}</p>')
        out.append('    </li>')
    out.append('  </ul>')
    out.append('  <h3 style="margin-top:18px">What stays open</h3>')
    out.append('  <ul>' + ''.join(f'<li>{esc(x)}</li>' for x in P['open_points']) + '</ul>')
    return '\n'.join(out)


def render_decisions(D, values):
    X, M = D['decisions'], D['meta']
    F = M['feedback']
    aname = {a['key']: a['name'] for a in X['areas']}
    n = len(X['cards'])
    out = [f'  <p class="lead">{esc(X["lead"])}</p>',
           '  <div class="callout">',
           f'    <p><strong>{esc(F["lead"])}</strong> <a href="{esc(M["issues_url"])}">{esc(M["issues_url"])}</a></p>',
           '    <ul>' + ''.join(f'<li>{esc(s)}</li>' for s in F['steps']) + '</ul>',
           '  </div>',
           '  <ul class="areas">' + ''.join(f'<li><b>{esc(a["name"])}.</b> {esc(a["detail"])}</li>' for a in X['areas']) + '</ul>',
           '  <div class="ctl">',
           '    <div class="ctl-item"><span class="ctl-label" id="l-dec-area">Area</span>',
           '      <div class="seg" id="dec-area" role="group" aria-labelledby="l-dec-area">',
           f'        <button type="button" data-v="all" aria-pressed="true">All ({n})</button>']
    for a in X['areas']:
        k = sum(1 for c in X['cards'] if c['area'] == a['key'])
        out.append(f'        <button type="button" data-v="{esc(a["key"])}" aria-pressed="false">{esc(a["name"])} ({k})</button>')
    out += ['      </div>', '    </div>',
            '    <button type="button" class="btn" id="dec-open" aria-pressed="false">Open all cards</button>',
            f'    <p class="count small" id="dec-count" role="status" aria-live="polite">{n} of {n} decisions shown</p>',
            '  </div>',
            '  <ul class="cards">']
    for c in X['cards']:
        url = M['issues_url'] + '/new?title=' + quote(f"{c['id']}: {c['question']}")
        rec = c['recommendation'].format_map(values)
        dec = c.get('decided')    # {"date", "text", optional "short"}: a decision of the lead of work package 2
        out.append(f'    <li class="card{" decided" if dec else ""}" id="decision-{esc(c["id"])}" data-area="{esc(c["area"])}">')
        out.append('      <details>')
        out.append(f'        <summary><span class="cid">{esc(c["id"])}</span><h3>{esc(c["question"])}</h3></summary>')
        out.append('        <dl>')
        if dec:
            out.append(f'          <dt>Decision of {esc(dec["date"])}</dt><dd>{esc(dec["text"].format_map(values))}</dd>')
        out.append('          <dt>Options</dt><dd><ul>' + ''.join(f'<li>{esc(o)}</li>' for o in c['options']) + '</ul></dd>')
        out.append(f'          <dt>{"Proposal before the decision" if dec else "Proposal at this time (not decided)"}</dt><dd>{esc(rec)}</dd>')
        out.append(f'          <dt>What it changes</dt><dd>{esc(c["effect"].format_map(values))}</dd>')
        out.append('        </dl>')
        out.append('      </details>')
        if dec:
            out.append(f'      <p class="cshort"><b>Decided on {esc(dec["date"])}:</b> {esc(dec.get("short") or first_sentence(dec["text"]))}</p>')
        else:
            out.append(f'      <p class="cshort"><b>Proposal, not decided:</b> {esc(c.get("short") or first_sentence(rec))}</p>')
        out.append(f'      <p class="fb"><a href="{esc(url)}">Give feedback on {esc(c["id"])}</a> <span class="small">({esc(aname[c["area"]])})</span></p>')
        out.append('    </li>')
    out.append('  </ul>')
    return '\n'.join(out)


def render_footer(D):
    M = D['meta']
    out = ['    <h2>Where the numbers come from</h2>',
           '    <ul>' + ''.join(f'<li>{esc(s)}</li>' for s in M['sources']) + '</ul>',
           f'    <p>{esc(M["tokenizer_note"])}</p>',
           f'    <p>{esc(M["licence_note"])}</p>',
           f'    <p>{esc(M["date_note"].format_map({"state_date": M["state_date"], "catalogue_date": M["catalogue_date"]}))} '
           f'The files of this page, with the numbers as JSON: <a href="{esc(M["repository_url"])}">{esc(M["repository_url"])}</a>.</p>']
    return '\n'.join(out)


def page_data(D, agg, tot):
    C, M = D['catalogue'], D['meta']
    groups = [{'key': g['key'], 'name': g['name'], 'plan_share_pct': g['plan_share_pct'], 'need_first_b': g['need_first_phase_b'],
               'need_goal_b': g['need_goal_b'], 'unique_b': g['unique_b'], 'collected_b': round(agg[g['key']]['collected_b'], 3),
               'largest': g['largest']} for g in C['groups']]
    datasets = [{'name': d['name'], 'group': d['group'], 'unique_b': d['tokens_unique_b'], 'collected_b': d['tokens_collected_b'],
                 'docs_m': round(d['documents'] / 1e6, 6), 'text_gb': d['text_gb']} for d in C['datasets']]
    S = D['selection']
    dynaword = [{'name': c['language'] + (f" ({c['coverage']})" if c['coverage'] else ''), 'measured_b': c['measured_b'], 'held_b': c['held_b'],
                 'new_b': c['new_b'], 'new_forum_b': c['new_forum_b']} for c in D['dynaword']['collections']]
    selection = [{'key': k, 'label': S['statuses'][k]['label'], 'cls': STATUS_CLASS[k], 'tokens_b': round(tot['selection']['by_status'][k], 3)}
                 for k in S['bar_statuses']]
    X = D['state']
    return {'state_groups': state_groups(D, tot), 'state_note': X['state_chart']['note'],
            'native_need': X['native_chart']['rows'], 'native_note': X['native_chart']['note'],
            'goal_t': M['goal_t'], 'first_phase_t': M['first_phase_t'], 'groups': groups, 'datasets': datasets,
            'languages': C['languages'], 'language_kinds': C['language_kinds'], 'models': C['models'],
            'labels_october': C['labels_october'], 'quality_order': C['quality_order'], 'dynaword': dynaword, 'selection': selection}


# --------------------------------------------------------------------------------------------- build

def build():
    D = load()
    agg, tot, values = compute(D)
    M = D['meta']
    T = M['texts']
    parts = {
        'SHORT_TITLE': esc(M['short_title']), 'DESCRIPTION': esc(M['description']), 'TITLE': esc(M['title']), 'EYEBROW': esc(M['eyebrow']),
        'DATE_NOTE': esc(M['date_note'].format_map(values)), 'UNITS_NOTE': esc(M['units_note']),
        'CATALOGUE_DATE': esc(M['catalogue_date']), 'GOAL_T': esc(values['goal_t']), 'FIRST_T': esc(values['first_phase_t']),
        'INTRO': render_intro(D, values), 'STATE': render_state(D, tot, values), 'STATE_DATE': esc(D['state']['state']),
        'NATIVE_CHART': render_native_chart(D, values), 'TERMS': render_terms(D), 'TILES': render_tiles(D, tot, values),
        'SUPPLY_LEAD': paras([t.format_map(values) for t in T['supply_lead']], 'lead'),
        'SUPPLY_NOTES': paras([t.format_map(values) for t in T['supply_notes']], 'note'),
        'DATASETS_LEAD': paras([t.format_map(values) for t in T['datasets_lead']], 'lead'),
        'DS_COUNT': f"{tot['datasets']} of {tot['datasets']} data sets shown",
        'DATASET_TABLE': render_dataset_table(D, agg, tot), 'DATASETS_NOTES': render_datasets_notes(D, values),
        'GROUP_BUTTONS': render_group_buttons(D),
        'LANGUAGE_NOTE': paras([t.format_map(values) for t in T['language_note']], 'note'),
        'LABELS_SUB': esc(T['labels_sub'].format_map(values)),
        'DYNAWORD': render_dynaword(D, tot, values), 'PROCESSING': render_processing(D, values), 'PIPELINE': render_pipeline(D),
        'SELECTION': render_selection(D, tot, values), 'DECISIONS': render_decisions(D, values), 'FOOTER': render_footer(D),
        'CSS': (SRC / 'style.css').read_text(encoding='utf-8').rstrip('\n'),
        'JS': (SRC / 'app.js').read_text(encoding='utf-8').rstrip('\n'),
        'DATA_JSON': json.dumps(page_data(D, agg, tot), ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'),
    }
    template = (SRC / 'template.html').read_text(encoding='utf-8')
    missing = set(re.findall(r'\{\{([A-Z_]+)\}\}', template)) - set(parts)
    if missing:
        raise SystemExit(f'template placeholders without content: {sorted(missing)}')
    page = re.sub(r'\{\{([A-Z_]+)\}\}', lambda m: parts[m.group(1)], template)
    return D, agg, tot, page


def main():
    check = '--check' in sys.argv
    D, agg, tot, page = build()
    bad = check_totals(D, agg, tot)
    hits = public_scan(page)
    for x in hits:
        print('public scan:', x)
    if check:
        current = OUT.read_text(encoding='utf-8') if OUT.exists() else ''
        same = current == page
        print('index.html is up to date' if same else 'index.html is NOT up to date: run python3 build.py')
        if bad or not same:
            raise SystemExit(1)
        return
    OUT.write_text(page, encoding='utf-8')
    print(f'wrote {OUT.name}: {len(page.encode("utf-8")):,} bytes')
    if bad:
        raise SystemExit('totals do not agree with the report: ' + ', '.join(bad))


if __name__ == '__main__':
    main()
