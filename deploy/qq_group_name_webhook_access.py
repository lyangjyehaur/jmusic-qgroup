#!/usr/bin/env python3
"""Restrict the dedicated IPv4 wake-up port; never touch other service rules."""
import argparse
import subprocess
from pathlib import Path
from qq_group_name_reminder import Config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', required=True, type=Path)
    args = parser.parse_args()
    config = Config.load(args.config)
    if not config.webhook_port:
        return
    chain = 'QGROUP_NAME_HOOK'
    def iptables(*arguments, check=True):
        return subprocess.run(['/usr/sbin/iptables', '-w', '5', *arguments], check=check, capture_output=True)
    iptables('-N', chain, check=False)
    iptables('-F', chain)
    for source in config.webhook_sources:
        iptables('-A', chain, '-s', source, '-j', 'ACCEPT')
    iptables('-A', chain, '-j', 'DROP')
    rule = ['INPUT', '-p', 'tcp', '--dport', str(config.webhook_port), '-j', chain]
    if iptables('-C', *rule, check=False).returncode:
        iptables('-I', 'INPUT', '1', *rule[1:])


if __name__ == '__main__':
    main()
