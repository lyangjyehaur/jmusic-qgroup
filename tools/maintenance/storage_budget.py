"""Task growth estimates shared by storage checks and archive restoration."""
import shutil

MIB = 1024 ** 2
STAGE_LIMIT_BYTES = 512 * MIB
PROJECT_LIMITS = {'allocatedBytes': 5 * 1024 ** 3,
                  'cacheBytes': 128 * MIB}


def estimate_restore_bytes(sizes, directory_count=0):
    # File blocks, directory metadata and a proportional margin for xattrs,
    # archive extraction and estimation error. No machine-wide free reserve.
    blocks = sum(((size + 4095) // 4096) * 4096 for size in sizes)
    blocks += (directory_count + 1) * 4096
    return (blocks * 5 + 3) // 4


def validate_growth(expected_growth_bytes):
    if not isinstance(expected_growth_bytes, int) or not 0 <= expected_growth_bytes <= STAGE_LIMIT_BYTES:
        raise ValueError('expected growth must be within the 512 MiB stage budget')


def require_growth_space(path, expected_growth_bytes):
    validate_growth(expected_growth_bytes)
    free = shutil.disk_usage(path).free
    if free < expected_growth_bytes:
        raise ValueError(f'insufficient space for task growth: need {expected_growth_bytes} bytes, have {free}')
    return free


def budget_violations(result, expected_growth_bytes=0):
    validate_growth(expected_growth_bytes)
    # The user's 2026-12-20 clarification makes cumulative sizes cleanup
    # observations. Only actual capacity and complete accounting block work.
    violations = []
    if result['freeBytes'] < expected_growth_bytes:
        violations.append(f'insufficient space for {expected_growth_bytes} bytes of task growth')
    if result['errors']:
        violations.append('inventory incomplete')
    return violations


def budget_warnings(result, expected_growth_bytes=0):
    """Report cleanup targets without preventing necessary development."""
    validate_growth(expected_growth_bytes)
    warnings = [f'{name} exceeds cleanup reference {limit}; review unnecessary allocation'
                for name, limit in PROJECT_LIMITS.items() if result[name] > limit]
    limit = PROJECT_LIMITS['allocatedBytes']
    if result['allocatedBytes'] <= limit < result['allocatedBytes'] + expected_growth_bytes:
        warnings.append(f'allocatedBytes plus task growth exceeds cleanup reference {limit}')
    return warnings
