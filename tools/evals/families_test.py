"""No provider, data files, or optional optimizer dependencies required."""
import unittest
from families import MetricBudget, compare_scores, freeze


def records(n=6):
    return [{"id": str(i), "family": str(i), "input": {"brief": i}} for i in range(n)]


def scores(rows, point):
    return [dict(id=r["id"], score=point, out={}) for r in rows]


class Families(unittest.TestCase):
    def test_split(self):
        a, b = records(2)
        self.assertEqual(freeze("v", train=[a, b]), freeze("v", train=[b, a]))
        self.assertNotEqual(freeze("v", train=[a]), freeze("v", train=[dict(a, expect=False)]))
        for k in ("id", "family", "input"):
            with self.assertRaisesRegex(ValueError, k):
                freeze("v", train=[a], test=[{**b, k: a[k]}])
        with self.assertRaises(ValueError):
            freeze("v", val=[a, a])
        with self.assertRaises(ValueError):
            freeze("v", test=[])

    def test_budget(self):
        from types import SimpleNamespace
        with self.assertRaises(ValueError):
            MetricBudget(2, 3, 3)
        budget = MetricBudget(15, 3, 3)
        budget.charge(3)
        self.assertFalse(budget(SimpleNamespace(total_num_evals=3)))
        budget.charge(3)
        self.assertFalse(budget(SimpleNamespace(total_num_evals=6)))
        budget.charge(3)
        self.assertTrue(budget(SimpleNamespace(total_num_evals=9)))
        with self.assertRaises(ValueError):
            budget.charge(7)
        self.assertEqual(budget.used, 9)

    def test_edits(self):
        rows = [dict(r, family="one") for r in records(50)]
        a, b = scores(rows, 0), scores(rows, 1)
        result = compare_scores(rows, a, b)
        self.assertEqual((result["decision"], result["adopt"], result["ci95"]), ("insufficient", False, None))
        rows[-1]["family"] = "two"
        b[-1]["score"] = 0
        self.assertEqual(compare_scores(rows, a, b)["gain"], 0.5)

    def test_comparison(self):
        rows = records()
        a, b = scores(rows, 0), scores(rows, 1)
        self.assertEqual(compare_scores(rows, a, b)["decision"], "review")
        self.assertFalse(compare_scores(rows, b, a)["adopt"])
        self.assertFalse(compare_scores(rows, a, a)["adopt"])
        with self.assertRaises(ValueError):
            compare_scores(rows, a, b[::-1])
        with self.assertRaises(ValueError):
            compare_scores(rows, a, b[:-1])
        b[0]["failed"] = True
        self.assertFalse(compare_scores(rows, a, b)["adopt"])
        del b[0]["failed"]
        for r in a + b:
            r["parts"] = {"valid": 1, "holds": 1}
        b[0]["parts"]["holds"] = 0
        self.assertFalse(compare_scores(rows, a, b, story=True)["adopt"])
        del b[0]["parts"]
        with self.assertRaises(KeyError):
            compare_scores(rows, a, b, story=True)


if __name__ == "__main__":
    unittest.main()
