"""Delivery gate must block anything without full evidence."""
import importlib.util
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/delivery_gate.py'
spec = importlib.util.spec_from_file_location('delivery_gate', SCRIPT)
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

BODY = '\n'.join(f'## {s}\n<!-- dica -->\nconteudo real' for s in g.SECTIONS)
HEAD = 'abc123'
REVIEW = [{'user': {'login': 'copilot-pull-request-reviewer[bot]'}, 'commit_id': HEAD}]
DONE = {'unit': 'ci', 'ords': 'ci'}


def check(**over):
    args = dict(title='feat(db): add queue', body=BODY, base='dev', head='feat/x',
                head_sha=HEAD, reviews=REVIEW, gates=DONE)
    args.update(over)
    return g.problems(**args)


class DeliveryGateTests(unittest.TestCase):
    def test_complete_pr_to_dev_passes(self):
        self.assertEqual(check(), [])

    def test_title_must_be_conventional(self):
        self.assertTrue(check(title='Add queue'))
        self.assertTrue(check(title='feat: '))
        self.assertEqual(check(title='fix!: drop field'), [])

    def test_sections_need_content_beyond_comments(self):
        empty = BODY.replace('conteudo real', '', 1)
        self.assertTrue(check(body=empty))
        self.assertTrue(check(body=None))

    def test_review_must_be_copilot_on_current_head(self):
        self.assertTrue(check(reviews=[]))
        self.assertTrue(check(reviews=[{**REVIEW[0], 'commit_id': 'old'}]))
        self.assertTrue(check(reviews=[{'user': {'login': 'someone'}, 'commit_id': HEAD}]))

    def test_agent_review_needs_trusted_author_head_and_approval(self):
        ok = {'user': {'login': 'owner'}, 'commit_id': HEAD, 'author_association': 'OWNER',
              'body': f'agent-review: {HEAD} APROVADO'}
        self.assertEqual(check(reviews=[ok]), [])
        self.assertTrue(check(reviews=[{**ok, 'author_association': 'NONE'}]))
        self.assertTrue(check(reviews=[{**ok, 'body': f'agent-review: {HEAD} REPROVADO'}]))
        self.assertTrue(check(reviews=[{**ok, 'body': 'agent-review: old APROVADO'}]))
        self.assertTrue(check(reviews=[{**ok, 'commit_id': 'old'}]))
        self.assertTrue(check(reviews=[ok, {**ok, 'body': f'agent-review: {HEAD} REPROVADO'}]))
        self.assertTrue(check(reviews=[{**ok, 'state': 'DISMISSED'}]))
        self.assertTrue(check(reviews=[{**REVIEW[0], 'state': 'DISMISSED'}]))

    def test_promotion_order_is_dev_homol_prod(self):
        self.assertEqual(check(base='homol', head='dev'), [])
        self.assertEqual(check(base='prod', head='homol'), [])
        self.assertTrue(check(base='homol', head='feat/x'))
        self.assertTrue(check(base='prod', head='dev'))
        self.assertTrue(check(base='dev', head='prod'))
        self.assertTrue(check(base='main', head='feat/x'))
        self.assertTrue(check(base='homol', head='dev', same_repo=False))

    def test_pending_suites_block_only_promotion(self):
        pending = {'unit': 'ci', 'ords': 'pending'}
        self.assertEqual(check(gates=pending), [])
        self.assertTrue(check(base='homol', head='dev', gates=pending))
        self.assertTrue(check(base='prod', head='homol', gates={}))


if __name__ == '__main__':
    unittest.main()
