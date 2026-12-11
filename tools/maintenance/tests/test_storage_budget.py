import shutil
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from storage_budget import (MIB, PROJECT_LIMITS, budget_violations,
                            estimate_restore_bytes, require_growth_space)


class StorageBudgetTest(unittest.TestCase):
    def result(self, free):
        return {**{k: 0 for k in PROJECT_LIMITS}, 'freeBytes': free, 'errors': []}

    def test_readonly_inventory_has_no_unrelated_machine_reserve(self):
        self.assertEqual(budget_violations(self.result(MIB)), [])

    def test_declared_growth_and_project_limits_are_both_enforced(self):
        self.assertEqual(budget_violations(self.result(384 * MIB), 384 * MIB), [])
        self.assertTrue(budget_violations(self.result(384 * MIB - 1), 384 * MIB))
        for key, maximum in PROJECT_LIMITS.items():
            result = self.result(2 * 1024 ** 3)
            result[key] = maximum + 1
            self.assertTrue(budget_violations(result, MIB))
        for growth in [-1, 512 * MIB + 1]:
            with self.assertRaisesRegex(ValueError, '512 MiB'):
                budget_violations(self.result(20 * 1024 ** 3), growth)

    def test_restore_counts_small_file_blocks_directories_and_margin(self):
        self.assertEqual(estimate_restore_bytes([1, 4097], 2), 30720)
        need = estimate_restore_bytes([100], 1)
        with patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(need, 0, need)):
            self.assertEqual(require_growth_space(Path('.'), need), need)
        with patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(need, 1, need - 1)):
            with self.assertRaisesRegex(ValueError, 'insufficient space'):
                require_growth_space(Path('.'), need)


if __name__ == '__main__':
    unittest.main()
