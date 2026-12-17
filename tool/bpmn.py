#!/usr/bin/env python3
"""work_process/*_work_process/ 의 README.md를 읽어 BPMN과 SVG를 만든다."""
import os
import re
import sys
from xml.sax.saxutils import escape, quoteattr

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TYPE_ORDER = ['analysis', 'design', 'authoring', 'verification']

COL_W, ROW_H = 300, 190
HEAD_W = 30
TASK_W, TASK_H = 120, 70
GW = 40
EV = 36
DATA_W, DATA_H = 36, 46


def read(path):
    """README.md 하나를 읽는다."""
    lines = open(path, encoding='utf-8').read().splitlines()
    doc = {'path': path, 'en': lines[0].lstrip('# ').strip(), 'ko': lines[1].strip(),
           'desc': '', 'sections': {}}
    section = None
    for line in lines[2:]:
        if line.startswith('## '):
            section = line[3:].strip()
            doc['sections'][section] = []
        elif section is None:
            if line.strip() and not doc['desc']:
                doc['desc'] = line.strip()
        elif line.startswith('- '):
            doc['sections'][section].append(line[2:].strip())
    return doc


def load(process_dir):
    """작업 프로세스 하나에서 작업 단계, 작업 유형, 작업 항목을 모은다."""
    phase_root = os.path.join(process_dir, 'work_phase')
    items, lanes, errors = {}, [], []
    phases = [d for d in sorted(os.listdir(phase_root))
              if os.path.isdir(os.path.join(phase_root, d))]
    phase_docs = {p: read(os.path.join(phase_root, p, 'README.md')) for p in phases}

    # 작업 단계는 시점의 링크를 따라 순서를 정한다.
    def phase_rank(p, seen=()):
        preds = []
        for w in phase_docs[p]['sections'].get('시점', []):
            m = re.match(r'\[.*\]\((.*)\)$', w)
            if m:
                target = os.path.basename(os.path.dirname(os.path.normpath(
                    os.path.join(phase_root, p, m.group(1)))))
                if target in phase_docs and target not in seen:
                    preds.append(phase_rank(target, seen + (p,)) + 1)
        return max(preds, default=0)
    linked = set()
    for p in phases:
        for w in phase_docs[p]['sections'].get('시점', []):
            m = re.match(r'\[.*\]\((.*)\)$', w)
            if m:
                linked.update((p, os.path.basename(os.path.dirname(os.path.normpath(
                    os.path.join(phase_root, p, m.group(1)))))))
    # 다른 작업 단계와 이어지지 않은 작업 단계는 뒤에 둔다.
    phases.sort(key=lambda p: (p not in linked, phase_rank(p), p))

    for p in phases:
        type_root = os.path.join(phase_root, p, 'work_type')
        if not os.path.isdir(type_root):
            continue
        types = [t for t in os.listdir(type_root) if os.path.isdir(os.path.join(type_root, t))]
        types.sort(key=lambda t: (TYPE_ORDER.index(t) if t in TYPE_ORDER else 99, t))
        for t in types:
            tdoc = read(os.path.join(type_root, t, 'README.md'))
            lanes.append({'phase': p, 'type': t, 'phase_ko': phase_docs[p]['ko'], 'type_ko': tdoc['ko']})
            item_root = os.path.join(type_root, t, 'work_item')
            if not os.path.isdir(item_root):
                continue
            for i in sorted(os.listdir(item_root)):
                f = os.path.join(item_root, i, 'README.md')
                if os.path.isfile(f):
                    doc = read(f)
                    doc.update(key=os.path.normpath(os.path.dirname(f)), lane=(p, t), name=i)
                    items[doc['key']] = doc

    for doc in items.values():
        doc['preds'], doc['events'] = [], []
        for w in doc['sections'].get('시점', []):
            m = re.match(r'\[.*\]\((.*)\)$', w)
            if not m:
                doc['events'].append(w)
                continue
            target = os.path.normpath(os.path.join(doc['key'], os.path.dirname(m.group(1))))
            if target in items:
                doc['preds'].append(target)
            else:
                errors.append(f"{os.path.relpath(doc['path'], ROOT)}: 시점의 링크가 작업 항목이 아니다: {m.group(1)}")
        doc['inputs'] = doc['sections'].get('입력', [])
        doc['outputs'] = doc['sections'].get('출력', [])
        for need in ('시점', '입력', '출력'):
            if not doc['sections'].get(need):
                errors.append(f"{os.path.relpath(doc['path'], ROOT)}: {need}이 없다")
    return lanes, items, errors


def build(lanes, items, errors):
    """작업 항목을 BPMN의 노드와 흐름으로 바꾸고 자리를 정한다."""
    rank = {}

    def rank_of(k, seen=()):
        if k in seen:
            errors.append(f"{os.path.relpath(items[k]['path'], ROOT)}: 시점이 돌고 돈다")
            return 0
        if k not in rank:
            rank[k] = max((rank_of(p, seen + (k,)) + 1 for p in items[k]['preds']), default=0) + 0
        return rank[k]
    for k in items:
        rank_of(k)

    succs = {k: [] for k in items}
    for k, doc in items.items():
        for p in doc['preds']:
            succs[p].append(k)

    ids = {}
    for k, doc in items.items():
        ids[k] = f"{doc['lane'][0]}_{doc['lane'][1]}_{doc['name']}"

    nodes, flows = [], []
    # 열 0은 시작 이벤트가 쓴다.
    for k, doc in sorted(items.items(), key=lambda kv: (rank[kv[1]['key']], kv[1]['name'])):
        col = rank[k] + 1
        for n, text in enumerate(doc['events']):
            nodes.append({'id': f'Start_{ids[k]}_{n}', 'kind': 'start', 'name': text,
                          'lane': doc['lane'], 'col': col - 1})
        nodes.append({'id': f'Task_{ids[k]}', 'kind': 'task', 'name': doc['ko'], 'doc': doc,
                      'lane': doc['lane'], 'col': col})
        if not succs[k]:
            nodes.append({'id': f'End_{ids[k]}', 'kind': 'end', 'name': '', 'lane': doc['lane'], 'col': col + 1})

    lane_index = {(l['phase'], l['type']): n for n, l in enumerate(lanes)}
    stacks = {}
    for node in nodes:
        slot = (node['lane'], node['col'])
        node['stack'] = stacks.get(slot, 0)
        stacks[slot] = node['stack'] + 1
    lane_rows = [max([c for (l, _), c in stacks.items() if l == (ln['phase'], ln['type'])], default=1)
                 for ln in lanes]
    lane_y = [sum(lane_rows[:n]) * ROW_H for n in range(len(lanes))]
    x_origin = HEAD_W * 3

    by_id = {}
    for node in nodes:
        x0 = x_origin + node['col'] * COL_W
        y0 = lane_y[lane_index[node['lane']]] + node['stack'] * ROW_H
        cy = y0 + 20 + TASK_H / 2
        node['cy'] = cy
        if node['kind'] == 'task':
            node['box'] = (x0 + 80, y0 + 20, TASK_W, TASK_H)
        else:
            node['box'] = (x0 + 80 + (TASK_W - EV) / 2, cy - EV / 2, EV, EV)
        node['in'] = (node['box'][0], cy)
        node['out'] = (node['box'][0] + node['box'][2], cy)
        node['row_top'] = y0
        by_id[node['id']] = node

    gateways, data = [], []
    for k, doc in items.items():
        node = by_id[f'Task_{ids[k]}']
        x0 = x_origin + node['col'] * COL_W
        sources = [by_id[f'Task_{ids[p]}'] for p in doc['preds']] + \
                  [by_id[f'Start_{ids[k]}_{n}'] for n in range(len(doc['events']))]
        node['sources'] = sources
        if len(sources) > 1:
            g = {'id': f'Join_{ids[k]}', 'kind': 'gateway', 'lane': doc['lane'],
                 'box': (x0 + 10, node['cy'] - GW / 2, GW, GW)}
            gateways.append(g)
            flows.append((g['id'], node['id'], [(x0 + 10 + GW, node['cy']), node['in']]))
            node['in'] = (x0 + 10, node['cy'])
            node['in_id'] = g['id']
        else:
            node['in_id'] = node['id']
        targets = len(succs[k]) + (0 if succs[k] else 1)
        if targets > 1:
            g = {'id': f'Split_{ids[k]}', 'kind': 'gateway', 'lane': doc['lane'],
                 'box': (x0 + 230, node['cy'] - GW / 2, GW, GW)}
            gateways.append(g)
            flows.append((node['id'], g['id'], [node['out'], (x0 + 230, node['cy'])]))
            node['out'] = (x0 + 230 + GW, node['cy'])
            node['out_id'] = g['id']
        else:
            node['out_id'] = node['id']
        for n, name in enumerate(doc['outputs']):
            bx = node['box'][0] + 10 + n * (DATA_W + 30)
            data.append({'id': f'Data_{ids[k]}_{n}', 'name': name, 'task': node,
                         'box': (bx, node['box'][1] + TASK_H + 20, DATA_W, DATA_H)})

    for node in nodes:
        node.setdefault('in_id', node['id'])
        node.setdefault('out_id', node['id'])

    def route(src, dst):
        (sx, sy), (tx, ty) = src['out'], dst['in']
        if sy == ty and dst['col'] - src['col'] == 1:
            return [(sx, sy), (tx, ty)]
        mid = x_origin + dst['col'] * COL_W - 5
        if dst['col'] - src['col'] == 1:
            return [(sx, sy), (mid, sy), (mid, ty), (tx, ty)]
        lift = src['row_top'] + 8
        near = sx + 12
        return [(sx, sy), (near, sy), (near, lift), (mid, lift), (mid, ty), (tx, ty)]

    for k, doc in items.items():
        node = by_id[f'Task_{ids[k]}']
        for src in node['sources']:
            flows.append((src['out_id'], node['in_id'], route(src, node)))
        if not succs[k]:
            end = by_id[f'End_{ids[k]}']
            flows.append((node['out_id'], end['id'], route(node, end)))

    cols = max(n['col'] for n in nodes) + 1
    size = (x_origin + cols * COL_W, sum(lane_rows) * ROW_H)
    produced = {name for doc in items.values() for name in doc['outputs']}
    external = sorted({name for doc in items.values() for name in doc['inputs']} - produced)
    return {'nodes': nodes, 'gateways': gateways, 'flows': flows, 'data': data, 'lanes': lanes,
            'lane_y': lane_y, 'lane_rows': lane_rows, 'size': size, 'ids': ids, 'external': external}


def to_bpmn(name, title, g, items):
    q = quoteattr
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" '
           'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" '
           'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" '
           'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" '
           f'id="Definitions_{name}" targetNamespace="https://github.com/urmsori/fsw_work_process">',
           f'  <bpmn:collaboration id="Collaboration_{name}">',
           f'    <bpmn:participant id="Participant_{name}" name={q(title)} processRef="Process_{name}" />',
           '  </bpmn:collaboration>',
           f'  <bpmn:process id="Process_{name}" name={q(title)} isExecutable="false">',
           f'    <bpmn:laneSet id="LaneSet_{name}">']
    members = {}
    for n in g['nodes'] + g['gateways']:
        members.setdefault(n['lane'], []).append(n['id'])
    phases = []
    for ln in g['lanes']:
        if ln['phase'] not in phases:
            phases.append(ln['phase'])
    for p in phases:
        sub = [ln for ln in g['lanes'] if ln['phase'] == p]
        out.append(f'      <bpmn:lane id="Lane_{p}" name={q(sub[0]["phase_ko"])}>')
        out.append(f'        <bpmn:childLaneSet id="LaneSet_{p}">')
        for ln in sub:
            out.append(f'          <bpmn:lane id="Lane_{p}_{ln["type"]}" name={q(ln["type_ko"])}>')
            for m in members.get((p, ln['type']), []):
                out.append(f'            <bpmn:flowNodeRef>{m}</bpmn:flowNodeRef>')
            out.append('          </bpmn:lane>')
        out.append('        </bpmn:childLaneSet>')
        out.append('      </bpmn:lane>')
    out.append('    </bpmn:laneSet>')

    incoming, outgoing = {}, {}
    for n, (s, t, _) in enumerate(g['flows']):
        outgoing.setdefault(s, []).append(f'Flow_{n}')
        incoming.setdefault(t, []).append(f'Flow_{n}')

    def io(node_id):
        return [f'      <bpmn:incoming>{f}</bpmn:incoming>' for f in incoming.get(node_id, [])] + \
               [f'      <bpmn:outgoing>{f}</bpmn:outgoing>' for f in outgoing.get(node_id, [])]

    data_of = {}
    for d in g['data']:
        data_of.setdefault(d['task']['id'], []).append(d)
        out.append(f'    <bpmn:dataObject id="{d["id"]}_Object" name={q(d["name"])} />')
        out.append(f'    <bpmn:dataObjectReference id="{d["id"]}" name={q(d["name"])} dataObjectRef="{d["id"]}_Object" />')
    for node in g['nodes']:
        if node['kind'] == 'start':
            out.append(f'    <bpmn:startEvent id="{node["id"]}" name={q(node["name"])}>')
            out += io(node['id']) + ['    </bpmn:startEvent>']
        elif node['kind'] == 'end':
            out.append(f'    <bpmn:endEvent id="{node["id"]}">')
            out += io(node['id']) + ['    </bpmn:endEvent>']
        else:
            doc = node['doc']
            text = f"{doc['desc']}\n입력: {', '.join(doc['inputs'])}\n출력: {', '.join(doc['outputs'])}"
            out.append(f'    <bpmn:task id="{node["id"]}" name={q(node["name"])}>')
            out.append(f'      <bpmn:documentation>{escape(text)}</bpmn:documentation>')
            out += io(node['id'])
            out.append(f'      <bpmn:ioSpecification id="{node["id"]}_Io">')
            for n, v in enumerate(doc['inputs']):
                out.append(f'        <bpmn:dataInput id="{node["id"]}_In_{n}" name={q(v)} />')
            for n, v in enumerate(doc['outputs']):
                out.append(f'        <bpmn:dataOutput id="{node["id"]}_Out_{n}" name={q(v)} />')
            out.append('        <bpmn:inputSet>')
            for n, _ in enumerate(doc['inputs']):
                out.append(f'          <bpmn:dataInputRefs>{node["id"]}_In_{n}</bpmn:dataInputRefs>')
            out.append('        </bpmn:inputSet>')
            out.append('        <bpmn:outputSet>')
            for n, _ in enumerate(doc['outputs']):
                out.append(f'          <bpmn:dataOutputRefs>{node["id"]}_Out_{n}</bpmn:dataOutputRefs>')
            out.append('        </bpmn:outputSet>')
            out.append('      </bpmn:ioSpecification>')
            for n, d in enumerate(data_of.get(node['id'], [])):
                out.append(f'      <bpmn:dataOutputAssociation id="{d["id"]}_Association">')
                out.append(f'        <bpmn:sourceRef>{node["id"]}_Out_{n}</bpmn:sourceRef>')
                out.append(f'        <bpmn:targetRef>{d["id"]}</bpmn:targetRef>')
                out.append('      </bpmn:dataOutputAssociation>')
            out.append('    </bpmn:task>')
    for gw in g['gateways']:
        out.append(f'    <bpmn:parallelGateway id="{gw["id"]}">')
        out += io(gw['id']) + ['    </bpmn:parallelGateway>']
    for n, (s, t, _) in enumerate(g['flows']):
        out.append(f'    <bpmn:sequenceFlow id="Flow_{n}" sourceRef="{s}" targetRef="{t}" />')
    out.append('  </bpmn:process>')

    def shape(element, box, extra=''):
        x, y, w, h = box
        return [f'      <bpmndi:BPMNShape id="{element}_di" bpmnElement="{element}"{extra}>',
                f'        <dc:Bounds x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" />',
                '      </bpmndi:BPMNShape>']

    def edge(element, points):
        return [f'      <bpmndi:BPMNEdge id="{element}_di" bpmnElement="{element}">'] + \
               [f'        <di:waypoint x="{x:g}" y="{y:g}" />' for x, y in points] + \
               ['      </bpmndi:BPMNEdge>']

    width, height = g['size']
    out.append(f'  <bpmndi:BPMNDiagram id="Diagram_{name}">')
    out.append(f'    <bpmndi:BPMNPlane id="Plane_{name}" bpmnElement="Collaboration_{name}">')
    out += shape(f'Participant_{name}', (0, 0, width, height), ' isHorizontal="true"')
    for p in phases:
        idx = [n for n, ln in enumerate(g['lanes']) if ln['phase'] == p]
        y = g['lane_y'][idx[0]]
        h = sum(g['lane_rows'][n] for n in idx) * ROW_H
        out += shape(f'Lane_{p}', (HEAD_W, y, width - HEAD_W, h), ' isHorizontal="true"')
        for n in idx:
            out += shape(f'Lane_{p}_{g["lanes"][n]["type"]}',
                         (HEAD_W * 2, g['lane_y'][n], width - HEAD_W * 2, g['lane_rows'][n] * ROW_H),
                         ' isHorizontal="true"')
    for node in g['nodes'] + g['gateways']:
        out += shape(node['id'], node['box'])
    for d in g['data']:
        out += shape(d['id'], d['box'])
        x, y, w, h = d['box']
        tx, ty, tw, th = d['task']['box']
        out += edge(f'{d["id"]}_Association', [(x + w / 2, ty + th), (x + w / 2, y)])
    for n, (_, _, points) in enumerate(g['flows']):
        out += edge(f'Flow_{n}', points)
    out += ['    </bpmndi:BPMNPlane>', '  </bpmndi:BPMNDiagram>', '</bpmn:definitions>', '']
    return '\n'.join(out)


def wrap(text, limit):
    lines, line = [], ''
    for word in text.split(' '):
        if line and len(line) + 1 + len(word) > limit:
            lines.append(line)
            line = word
        else:
            line = f'{line} {word}'.strip()
    return lines + [line] if line else lines


def to_svg(title, g):
    width, height = g['size']
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:g} {height:g}" '
           f'width="{width:g}" height="{height:g}" font-family="sans-serif" font-size="12">',
           '<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">'
           '<path d="M0,0 L10,4 L0,8 z" fill="#333"/></marker></defs>',
           f'<rect width="{width:g}" height="{height:g}" fill="#fff"/>']

    def label(x, y, lines, anchor='middle', size=12):
        first = y - (len(lines) - 1) * (size + 2) / 2
        for n, line in enumerate(lines):
            out.append(f'<text x="{x:g}" y="{first + n * (size + 2):g}" text-anchor="{anchor}" '
                       f'dominant-baseline="middle" font-size="{size}">{escape(line)}</text>')

    def header(x, y, h, text):
        out.append(f'<text transform="translate({x + HEAD_W / 2:g},{y + h / 2:g}) rotate(-90)" '
                   f'text-anchor="middle" dominant-baseline="middle" font-size="13">{escape(text)}</text>')

    def frame(x, y, w, h):
        out.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" fill="none" stroke="#333"/>')

    frame(0, 0, width, height)
    header(0, 0, height, title)
    seen = []
    for n, ln in enumerate(g['lanes']):
        y, h = g['lane_y'][n], g['lane_rows'][n] * ROW_H
        if ln['phase'] not in seen:
            seen.append(ln['phase'])
            idx = [m for m, other in enumerate(g['lanes']) if other['phase'] == ln['phase']]
            ph = sum(g['lane_rows'][m] for m in idx) * ROW_H
            frame(HEAD_W, y, width - HEAD_W, ph)
            header(HEAD_W, y, ph, ln['phase_ko'])
        frame(HEAD_W * 2, y, width - HEAD_W * 2, h)
        header(HEAD_W * 2, y, h, ln['type_ko'])
    for _, _, points in g['flows']:
        path = ' '.join(f'{x:g},{y:g}' for x, y in points)
        out.append(f'<polyline points="{path}" fill="none" stroke="#333" marker-end="url(#arrow)"/>')
    for d in g['data']:
        x, y, w, h = d['box']
        ty = d['task']['box'][1] + TASK_H
        out.append(f'<line x1="{x + w / 2:g}" y1="{ty:g}" x2="{x + w / 2:g}" y2="{y:g}" stroke="#333" '
                   'stroke-dasharray="3,3" marker-end="url(#arrow)"/>')
        out.append(f'<path d="M{x:g},{y:g} h{w - 10:g} l10,10 v{h - 10:g} h{-w:g} z" fill="#fff" stroke="#333"/>')
        lines = wrap(d['name'], 7)
        label(x + w / 2, y + h + 10 + (len(lines) - 1) * 6.5, lines, size=11)
    for node in g['nodes']:
        x, y, w, h = node['box']
        if node['kind'] == 'task':
            out.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="8" fill="#fff" stroke="#333"/>')
            label(x + w / 2, y + h / 2, wrap(node['name'], 8))
        else:
            thick = 3 if node['kind'] == 'end' else 1
            out.append(f'<circle cx="{x + w / 2:g}" cy="{y + h / 2:g}" r="{w / 2:g}" fill="#fff" '
                       f'stroke="#333" stroke-width="{thick}"/>')
            if node['name']:
                lines = wrap(node['name'], 9)
                label(x + w / 2, y + h + 12 + (len(lines) - 1) * 6.5, lines, size=11)
    for gw in g['gateways']:
        x, y, w, h = gw['box']
        cx, cy = x + w / 2, y + h / 2
        out.append(f'<path d="M{cx:g},{y:g} L{x + w:g},{cy:g} L{cx:g},{y + h:g} L{x:g},{cy:g} z" fill="#fff" stroke="#333"/>')
        out.append(f'<path d="M{cx - 9:g},{cy:g} h18 M{cx:g},{cy - 9:g} v18" stroke="#333" stroke-width="2.5"/>')
    out.append('</svg>\n')
    return '\n'.join(out)


def main():
    base = os.path.join(ROOT, 'work_process')
    failed = False
    for name in sorted(os.listdir(base)):
        process_dir = os.path.join(base, name)
        if not os.path.isdir(os.path.join(process_dir, 'work_phase')):
            continue
        title = read(os.path.join(process_dir, 'README.md'))['ko']
        lanes, items, errors = load(process_dir)
        if not items:
            continue
        g = build(lanes, items, errors)
        for e in errors:
            print(f'오류: {e}', file=sys.stderr)
        failed = failed or bool(errors)
        open(os.path.join(process_dir, f'{name}.bpmn'), 'w', encoding='utf-8').write(to_bpmn(name, title, g, items))
        open(os.path.join(process_dir, f'{name}.svg'), 'w', encoding='utf-8').write(to_svg(title, g))
        print(f'{name}: 작업 항목 {len(items)}개, 흐름 {len(g["flows"])}개, 밖에서 받는 입력: {", ".join(g["external"])}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
