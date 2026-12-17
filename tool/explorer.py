#!/usr/bin/env python3
"""work_process/ 의 README.md를 읽어 작업 프로세스 탐색기(HTML 하나)를 만든다."""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bpmn import ROOT, TYPE_ORDER, read  # noqa: E402

OUTPUT = os.path.join(ROOT, 'work_process_explorer.html')


def node(directory, kind):
    doc = read(os.path.join(directory, 'README.md'))
    rel = os.path.relpath(directory, ROOT)
    when = []
    for w in doc['sections'].get('시점', []):
        m = re.match(r'\[.*\]\((.*)\)$', w)
        if m:
            target = os.path.normpath(os.path.join(directory, os.path.dirname(m.group(1))))
            when.append({'ref': os.path.relpath(target, ROOT)})
        else:
            when.append({'text': w})
    return {'id': rel, 'kind': kind, 'en': doc['en'], 'ko': doc['ko'], 'desc': doc['desc'],
            'path': os.path.join(rel, 'README.md'), 'when': when,
            'inputs': doc['sections'].get('입력', []), 'outputs': doc['sections'].get('출력', []),
            'children': []}


def subdirs(directory):
    if not os.path.isdir(directory):
        return []
    return [os.path.join(directory, d) for d in sorted(os.listdir(directory))
            if os.path.isfile(os.path.join(directory, d, 'README.md'))]


def phase_order(phases):
    """시점의 링크를 따라 작업 단계를 줄 세운다. 이어지지 않은 것은 뒤에 둔다."""
    by_id = {p['id']: p for p in phases}
    linked = set()
    for p in phases:
        for w in p['when']:
            if w.get('ref') in by_id:
                linked.update((p['id'], w['ref']))

    def rank(p, seen=()):
        refs = [w['ref'] for w in p['when'] if w.get('ref') in by_id and w['ref'] not in seen]
        return max((rank(by_id[r], seen + (p['id'],)) + 1 for r in refs), default=0)
    return sorted(phases, key=lambda p: (p['id'] not in linked, rank(p), p['id']))


def main():
    base = os.path.join(ROOT, 'work_process')
    root = node(base, 'root')
    for process_dir in subdirs(base):
        process = node(process_dir, 'process')
        for phase_dir in subdirs(os.path.join(process_dir, 'work_phase')):
            phase = node(phase_dir, 'phase')
            type_dirs = subdirs(os.path.join(phase_dir, 'work_type'))
            type_dirs.sort(key=lambda d: (TYPE_ORDER.index(os.path.basename(d))
                                          if os.path.basename(d) in TYPE_ORDER else 99, d))
            for type_dir in type_dirs:
                work_type = node(type_dir, 'type')
                work_type['children'] = [node(d, 'item') for d in subdirs(os.path.join(type_dir, 'work_item'))]
                phase['children'].append(work_type)
            process['children'].append(phase)
        process['children'] = phase_order(process['children'])
        root['children'].append(process)
    template = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'explorer.html'), encoding='utf-8').read()
    data = json.dumps(root, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    open(OUTPUT, 'w', encoding='utf-8').write(template.replace('/*DATA*/null', data))
    print(f'{os.path.relpath(OUTPUT, ROOT)}: 작업 프로세스 {len(root["children"])}개')
    return 0


if __name__ == '__main__':
    sys.exit(main())
