import shutil
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from storage_budget import (MIB, PROJECT_LIMITS, budget_violations, budget_warnings,
                            estimate_restore_bytes, require_growth_space)


class StorageBudgetTest(unittest.TestCase):
    def result(self, free):
        return {**{k: 0 for k in PROJECT_LIMITS}, 'freeBytes': free, 'errors': []}

    def test_readonly_inventory_has_no_unrelated_machine_reserve(self):
        self.assertEqual(budget_violations(self.result(MIB)), [])

    def test_actual_free_space_blocks_but_cumulative_sizes_only_warn(self):
        self.assertEqual(budget_violations(self.result(384 * MIB), 384 * MIB), [])
        self.assertTrue(budget_violations(self.result(384 * MIB - 1), 384 * MIB))
        for key, maximum in PROJECT_LIMITS.items():
            result = self.result(2 * 1024 ** 3)
            result[key] = maximum + 1
            self.assertEqual(budget_violations(result, MIB), [])
            self.assertTrue(budget_warnings(result, MIB))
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

    def test_growth_across_cleanup_reference_does_not_block_start(self):
        result = self.result(20 * 1024 ** 3)
        result['allocatedBytes'] = PROJECT_LIMITS['allocatedBytes'] - MIB
        self.assertEqual(budget_violations(result, MIB + 1), [])
        warnings = budget_warnings(result, MIB + 1)
        self.assertEqual(len(warnings), 1)
        self.assertIn('allocatedBytes plus ', warnings[0])
        self.assertEqual(budget_warnings(result), [])

    def test_large_artifacts_are_measured_without_independent_cap(self):
        result = self.result(1024 * MIB)
        result.update(allocatedBytes=4 * 1024 ** 3, artifactBytes=3 * 1024 ** 3 + MIB)
        self.assertEqual(budget_violations(result, 32 * MIB), [])
        result['allocatedBytes'] = PROJECT_LIMITS['allocatedBytes']
        self.assertEqual(budget_violations(result, MIB), [])

    def test_incomplete_inventory_still_blocks_work(self):
        result = self.result(20 * 1024 ** 3)
        result['errors'] = ['unknown directory could not be read']
        self.assertEqual(budget_violations(result, MIB), ['inventory incomplete'])

    def test_private_artifact_growth_does_not_reserve_cache_growth(self):
        result = self.result(20 * 1024 ** 3)
        result['cacheBytes'] = PROJECT_LIMITS['cacheBytes']
        self.assertEqual(budget_violations(result, 512 * MIB), [])


if __name__ == '__main__':
    unittest.main()
