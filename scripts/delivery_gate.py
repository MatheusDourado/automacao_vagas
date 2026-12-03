"""PR governance gate: Conventional Commits title, evidence sections, AI review on HEAD, promotion order."""
import json
import os
from pathlib import Path
import re
import sys
import urllib.request

SECTIONS = ('Motivo', 'Critérios de aceite', 'Evidências', 'Conflitos', 'Revisão')
TITLE = re.compile(r'^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([\w./-]+\))?!?: \S')
REVIEWERS = {'copilot-pull-request-reviewer[bot]', 'Copilot'}
TRUSTED = {'OWNER', 'MEMBER', 'COLLABORATOR'}  # repo publico: ninguem de fora valida revisao
FLOW = {'homol': 'dev', 'prod': 'homol'}  # base -> only allowed head
GATES = Path(__file__).resolve().parents[1] / '.github/promotion-gates.json'


def section(body, name):
    match = re.search(rf'^## {re.escape(name)}\s*$(.*?)(?=^## |\Z)', body, re.M | re.S)
    return match and re.sub(r'<!--.*?-->', '', match.group(1), flags=re.S).strip()


def reviewed(review, head_sha):
    if review['commit_id'] != head_sha or review.get('state') == 'DISMISSED':
        return False
    if review['user']['login'] in REVIEWERS:
        return True
    return (review.get('author_association') in TRUSTED
            and f'agent-review: {head_sha} APROVADO' in (review.get('body') or ''))


def problems(title, body, base, head, head_sha, reviews, gates, same_repo=True):
    found = []
    if not TITLE.match(title or ''):
        found.append('titulo fora de Conventional Commits (vira a mensagem do squash)')
    found += [f'secao vazia ou ausente: ## {s}' for s in SECTIONS if not section(body or '', s)]
    if any(f'agent-review: {head_sha} REPROVADO' in (r.get('body') or '') and r.get('author_association') in TRUSTED
           and r.get('state') != 'DISMISSED' for r in reviews):
        found.append(f'agent-review REPROVADO no HEAD {head_sha}')
    elif not any(reviewed(r, head_sha) for r in reviews):
        found.append(f'sem revisao de IA (Copilot ou agent-review APROVADO) no HEAD {head_sha}')
    if base not in ('dev', *FLOW):
        found.append(f'base {base} fora do fluxo dev -> homol -> prod')
    elif base in FLOW and (head != FLOW[base] or not same_repo):
        found.append(f'{base} so aceita PR vindo de {FLOW[base]}')
    elif base == 'dev' and head in FLOW:
        found.append('promocao reversa para dev bloqueada')
    if base in FLOW:
        pending = [k for k, v in gates.items() if v != 'ci'] if gates else ['(nenhuma suite declarada)']
        found += [f'suite de promocao pendente: {k}' for k in pending]
    return found


def reviews(repo, number, token):
    out, page = [], 1
    while True:
        req = urllib.request.Request(
            f'https://api.github.com/repos/{repo}/pulls/{number}/reviews?per_page=100&page={page}',
            headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json'})
        with urllib.request.urlopen(req, timeout=30) as resp:
            batch = json.load(resp)
        out += batch
        if len(batch) < 100:
            return out
        page += 1


def main():
    pr = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text(encoding='utf-8'))['pull_request']
    gates = json.loads(GATES.read_text(encoding='utf-8'))['suites']
    found = problems(pr['title'], pr['body'], pr['base']['ref'], pr['head']['ref'], pr['head']['sha'],
                     reviews(os.environ['GITHUB_REPOSITORY'], pr['number'], os.environ['GITHUB_TOKEN']), gates,
                     (pr['head']['repo'] or {}).get('full_name') == os.environ['GITHUB_REPOSITORY'])
    for item in found:
        print(f'::error::{item}')
    print('governance: ' + ('FAIL' if found else 'PASS'))
    return 1 if found else 0


if __name__ == '__main__':
    sys.exit(main())
