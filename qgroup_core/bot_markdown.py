"""Shared QQ custom-Markdown helpers (msg_type=2).

Both services need the same rules: web composes queued broadcasts, bot composes
passive replies and delivers both kinds. Keeping sanitising and safety checks in
qgroup_core avoids two divergent implementations, while this module deliberately
imports neither ``server`` nor ``qgroup_bot``.

Only syntax documented by QQ is emitted: headings, bold/italic/strike, links,
ordered/unordered lists, quotes and horizontal rules. Code fences and tables
are NOT supported. QQ only keeps an empty paragraph when the blank line holds a
zero-width space.

Official references (checked 2026-11-11):
  https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/type/markdown.html
  https://bot.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_messages.post.html
Custom Markdown in group/single chats has been open to all bots since
2026-04-23; no template application is required. A markdown body must NOT carry
``content`` at the same time.

Real-device findings (2026-11-11, test group):
* A card written with the documented syntax renders correctly. Backslash
  escapes, zero-width insertions next to syntax characters and full-width
  substitutions all render badly; QQ documents no escape mechanism at all.
* Inline syntax does NOT render when user text is put in a ``##`` heading or
  wrapped in a ``**...**`` span. A six-way comparison card confirmed that only
  plain lines (bare text, fixed heading + plain line, plain list item) render
  inline syntax correctly.

Therefore the trust boundary is explicit: **only system-authored fragments may
emit Markdown**. Every user-authored value (activity titles, places, notes,
change summaries) goes through plain_text(), which removes QQ syntax characters
and keeps the words. Styling that carries meaning -- for example a struck-out
old time next to a bold new time after a reschedule -- is composed from system
values by system_time_change(). Admin-written @md template bodies are trusted
too, but every substituted value is sanitised before substitution.
"""
import re
from urllib.parse import urlsplit
from .bot_settings import DEFAULT_WELCOME_TITLE

BLANK = '\u200B'
RULE = '***'
MAX_CHARS = 4000

_CONTROL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]')
# Platform mention markup must never survive: a title containing
# <qqbot-at-everyone /> would mention the whole group.
_PLATFORM_TAG = re.compile(r'<\s*/?\s*qqbot-at-[^>]*>', re.IGNORECASE)
_URL = re.compile(r'https?://([^\s<>"\[\]{}]+)', re.IGNORECASE)
# [text](url) and ![alt](url) keep their visible text but lose the link; QQ's
# autolink <https://...> loses the whole URL so it cannot become a hyperlink.
_LINK = re.compile(r'!?\[([^\]]*)\]\([^)]*\)')
_AUTOLINK = re.compile(r'<\s*https?://[^>]*>', re.IGNORECASE)
# QQ has no escape syntax: the only reliable way to stop user input from
# becoming a heading, emphasis, strike, quote, image or autolink is to remove
# the syntax characters. Brackets round Chinese text (e.g. (周六)) are kept:
# they are not Markdown by themselves once [ ] are gone.
_SYNTAX = re.compile(r'[*_`~<>\[\]!|\\#]')


def plain_text(text):
    """Return user-authored text as plain words, with QQ Markdown stripped.

    This is sanitising, not escaping. Real-device A/B/C/D probes showed
    backslashes, zero-width insertions and full-width replacements all render
    badly, and QQ documents no escape mechanism at all. So syntax is removed:
    links collapse to their visible text, autolinks and platform mention tags
    are dropped, emphasis/strike/heading/quote characters are removed, and
    newlines, tabs and control characters are folded into single spaces.

    Only system-authored fragments may emit Markdown after this point. A bare
    URL with no Markdown syntax is still visible to content_problem(), which
    keeps the existing outbound-link allowlist as a second safety net.
    """
    value = str(text if text is not None else '')
    value = _CONTROL.sub(' ', value)
    value = value.replace('\r', ' ').replace('\n', ' ').replace('\t', ' ')
    value = value.replace(BLANK, '')
    value = _PLATFORM_TAG.sub('', value)
    value = _AUTOLINK.sub('', value)
    value = _LINK.sub(lambda match: match.group(1), value)
    value = _SYNTAX.sub('', value)
    value = re.sub(r' {2,}', ' ', value).strip()
    # A leading "- " / "1. " could turn a plain line into an unwanted list.
    # Time strings like 11-13 and negative numbers have no following space,
    # so they are unaffected.
    return re.sub(r'^\s*(?:[-+]\s+|\d+[.)]\s+)', '', value).strip()


def plain_line(label, text):
    """Put sanitised user text on a plain line with a fixed system label.

    ``label`` is a fixed system string. QQ ignores inline syntax inside a
    ``##`` heading, so user values are never placed there; the label also stops
    a leading '#' / '-' / '1.' from injecting heading or list structure.
    """
    return label + plain_text(text)


def excerpt(text, limit):
    """Keep URL hosts intact at a bounded summary boundary."""
    value = str(text)
    if len(value) <= limit:
        return value
    for match in re.finditer(r'https?://\S+', value, re.IGNORECASE):
        if match.start() < limit < match.end():
            notice = '（链接请到活动页查看）' if limit >= 12 else '…'
            return excerpt(value[:match.start()], max(0, limit-len(notice)))+notice
    return value[:limit]


def system_time_change(previous, current):
    """System-authored reschedule fact: struck-out old time, bold new time.

    Both values are system-formatted timestamps, never user text. Returns None
    when there is no previous version or the time did not actually change.
    """
    before, after = plain_text(previous), plain_text(current)
    if not before or not after or before == after:
        return None
    return '**时间** ~~%s~~ → **%s**' % (before, after)


def has_unapproved_link(text, allowed_hosts=()):
    """Use the same URL allowlist for rich text, plain fallbacks and buttons."""
    if not allowed_hosts:
        return False
    hosts = {str(host).strip().lower() for host in allowed_hosts if host}
    for match in _URL.finditer(text):
        try:
            # Keep parentheses in userinfo, but drop a Markdown link's closing
            # delimiter so links to a bare origin also pass the allowlist.
            host = (urlsplit('https://' + match.group(1).rstrip(')')).hostname or '').lower()
        except ValueError:
            return True
        if host not in hosts:
            return True
    return False


def content_problem(text, allowed_hosts=()):
    """Return a refusal reason, or None when the markdown body is safe to send."""
    if not isinstance(text, str) or not text.strip():
        return 'markdown 内容为空'
    if _CONTROL.search(text):
        return 'markdown 含控制字符'
    if len(text) > MAX_CHARS:
        return 'markdown 超过 4000 字'
    if has_unapproved_link(text, allowed_hosts):
        return 'markdown 含未报备域名'
    return None


FACT_LABELS = {'时间', '地点', '报名截止', '费用', '费用约定', '最低成团',
               '退出期限', '人数', '当前阶段', '正式报名', '候补', '版本',
               '时区', '预计地点', '投票截止', '候选日期', '候选日期范围'}


def fact(line):
    value = plain_text(line)
    label, sep, rest = value.partition('：')
    return '**'+label+'**　'+rest if sep and label in FACT_LABELS else value


def list_item(line):
    """Lists are requested by the content's role, never by unknown user prose."""
    return '- '+plain_text(line)


POLL_RULES = {
    '过期候选停止收票，其余候选可继续投票。',
    '先选择可以参加的日期，开始时间与时长由发起者定案时补充，请再核对后报名。',
    '每个时段可选：可以／勉强可以／不行，截止前可改票。',
    '投票不占名额，发起者定案后需另行报名。',
}
POLL_HINT = '完整候选日期与安排请打开投票页查看。'


def poll_details(details):
    """Recognize fixed instructions, including in previously frozen contexts."""
    rules = [line for line in details if line in POLL_RULES]
    if not rules:
        return [fact(line) for line in details]
    return ([fact(line) for line in details if line not in POLL_RULES and line != POLL_HINT]
            + [BLANK, '**投票规则**'] + [list_item(line) for line in rules]
            + ([BLANK, plain_text(POLL_HINT)] if POLL_HINT in details else []))


def render_broadcast(label, title, details, url, *, link_label='查看活动',
                     notice=(), system_facts=(), footnote='', kind=''):
    facts = [str(line) for line in system_facts if str(line).strip()]
    nonempty = [line for line in details if str(line).strip()]
    facts += poll_details(nonempty) if kind == 'time_poll_published' else [fact(line) for line in nonempty]
    lines = ['## '+plain_text(label), plain_line('活动名称：', title)]
    if facts:
        lines += [BLANK]+facts
    if notice:
        lines += [BLANK, '## 逐人应付']+[fact(line) for line in notice if str(line).strip()]
    lines += [BLANK, '[%s](%s)' % (plain_text(link_label), url)]
    if footnote:
        lines += [BLANK, '> '+plain_text(footnote)]
    return '\n'.join(lines)


COMMAND_PRESENTATION = {
    '报名': ('报名入口', '查看安排并报名'), '我的': ('我的报名与款项', '查看我的'),
    '结算': ('活动结算', '查看结算'), '管理': ('活动管理', '管理活动'),
    '名额': ('报名名额', '查看报名'), '出席': ('出席记录', '核对出席'),
    '同行': ('同行报名', '管理同行'), '退出': ('退出报名', '申请退出'),
    '发起': ('发起活动', '填写活动'), '再约': ('再次发起', '复制安排'),
    '待确认': ('待确认参加', '登记待确认'), '确认安排': ('确认安排', '核对新版安排'),
    '地点': ('活动地点', '查看地点与导航'), '规则': ('活动规则', '查看费用与规则'),
    '款项': ('个人款项', '查看我的款项'), '账本': ('活动账本', '查看账本'),
    '已付款': ('付款申报', '申报实际转账'), '申报': ('款项申报', '核对并申报'),
    '补报': ('补报名入口', '查看补报名'), '认领': ('报名认领', '查看认领入口'),
    '协办': ('协办与交接', '查看协办权限'),
}


def activity_context(title, when, countdown=''):
    return [plain_line('活动名称：', title), BLANK, fact('时间：'+when)] + (
        ['**'+plain_text(countdown)+'**'] if countdown else [])


def render_help(commands, site, shortcuts, prefix='', selection_hint=None):
    lines = ['## 使用帮助']
    if prefix:
        lines.append('> '+plain_text(prefix))
    lines += [BLANK, '在群里 @ 机器人后发送指令，简繁均可。']
    queries, aliases = [], []
    shortcut_lines = [line for line in str(shortcuts).split('\n') if line.strip()]
    quotation_hint = '也可引用消息后只 @机器人，查询原文中的英文缩写。'
    i = 0
    while i < len(shortcut_lines):
        value = plain_text(shortcut_lines[i])
        entry = bool(re.match(r'^/\S+\s+[^/\s]', value))
        if value.startswith('/缩写 ') and shortcut_lines[i+1:i+2] == [quotation_hint]:
            value += ' '+plain_text(quotation_hint)
            i += 1
        (queries if entry else aliases).append(list_item(value) if entry else value)
        i += 1
    if queries:
        lines += [BLANK, '**独立查询**'] + sorted(queries, key=lambda line: not line.startswith('- /排行 '))
    lines += [BLANK, '**活动指令**']
    lines += ['- **%s**　%s' % (plain_text(item['name']), plain_text(item['desc'])) for item in commands]
    if aliases:
        lines += [BLANK, '**快捷指令**']
        for line in aliases:
            label, sep, rest = line.partition('：')
            lines.append('**'+label+'**　'+rest if sep and label in {'查看', '报名', '出席', '款项', '发起与交接'}
                         else re.sub(r'^快捷指令：', '', line))
    lines += [BLANK, selection_hint or '多场活动点对应链接，或发送 **/名额 2** 选择第 2 场。', BLANK,
              '> 机器人尚未绑定站内身份，不会替你报名、确认安排或登记付款；请登录网站核对提交。', BLANK,
              '[查看活动](%s/activities) · [隐私政策](%s/privacy) · [问题反馈](%s/contact)' % (site, site, site)]
    return '\n'.join(lines)


def render_command(command, head, body, url, link_label=None, *, context=None, items=()):
    heading, link = COMMAND_PRESENTATION.get(command, (command, '查看活动'))
    lines = ['## '+plain_text(heading)]
    if context:
        lines += activity_context(**context)
    elif head:
        lines += [BLANK, plain_text(head)]
    if body:
        lines += [BLANK]+[fact(line) for line in body]
    if items:
        lines += [BLANK]+[list_item(line) for line in items]
    if url:
        lines += [BLANK, '[%s](%s)' % (link_label or link, url)]
    return '\n'.join(lines)


def render_rules(context, fee_policy, deadline, url, description=''):
    rules = (['费用约定：'+fee_policy] if fee_policy else [] if description else ['费用约定：未填写，请向发起者确认'])
    if description:
        rules.append('注意事项：'+description)
    return render_command('规则', '', rules+['退出期限：'+deadline], url, context=context, items=[
        '期限后正式报名须申请退出；退出不等于退款。', '最终金额以核对发布的账单为准。',
    ])


def render_event(title, when, facts, url, link_label='查看活动', *, countdown=''):
    return '\n'.join(['## 活动详情']+activity_context(title, when, countdown)+[
        '**%s**　%s' % (plain_text(label), plain_text(value)) for label, value in facts
    ]+[BLANK, '[%s](%s)' % (link_label, url)])


def render_tasks(title, when, tasks, url, *, countdown=''):
    return '\n'.join(['## 活动待办']+activity_context(title, when, countdown)+[
        BLANK, '> 这是活动公开状态摘要，不是你的个人待办。', BLANK
    ]+([list_item(task) for task in tasks] or ['暂无公开状态提醒'])+[
        BLANK, '认领、退出审批、款项申报及个人补退款，请登录网站按权限查看。', BLANK,
        '[查看待办](%s)' % url])


def render_selection(items, command, site, *, more=False):
    cmd = plain_text(command)
    lines = ['## 选择活动', '点击活动链接，或发送 **/%s 序号**（例如 **/%s 1**）。' % (cmd, cmd), BLANK]
    for index, (title, when, url) in enumerate(items, 1):
        if index > 1:
            lines.append(BLANK)
        lines += ['%d. [%s](%s)' % (index, plain_text(title), url), fact('时间：'+when)]
    lines += [BLANK, '> 序号以最近一次 **/%s** 清单为准；活动增减后请重新查询。也可输入 8 位活动短码。' % cmd]
    if more:
        lines += [BLANK, '[查看更多活动](%s/)' % site]
    return '\n'.join(lines)


def render_no_events(site):
    return '\n'.join(['## 暂无可查询的活动', '目前没有进行中的公开活动，或该分类暂无已发布的公开活动。',
                       BLANK, '[查看网站活动](%s/)' % site])


def render_selection_error(message, command):
    reason, cmd = plain_text(message), plain_text(command)
    lines = ['## 无法选择活动', reason]
    if '请重新发送 /'+cmd+' 查看最新序号。' not in reason:
        lines += [BLANK, '请发送 **/'+cmd+'** 重新查看清单，或输入 8 位活动短码。']
    return '\n'.join(lines)


def _welcome_help_hint(message):
    return ('' if any(command in message.lower() for command in ('/帮助', '/幫助', '/help'))
            else '使用帮助：在群里 @ 机器人发送 /帮助（简繁均可）。')


def render_welcome_text(message, mention='', title=DEFAULT_WELCOME_TITLE):
    hint = _welcome_help_hint(message)
    return '\n'.join([title] + ([mention] if mention else []) + [message] + (['', hint] if hint else []))


def render_welcome(message, site, mention='', *, title=DEFAULT_WELCOME_TITLE, keyboard=False):
    base = str(site).rstrip('/')
    lines = ['## '+plain_text(title)]
    if mention:
        lines.append(mention)
    body = []
    for line in str(message).strip().replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        plain = plain_text(line)
        if plain:
            body.append(plain)
        elif body and body[-1] != BLANK:
            body.append(BLANK)
    if body and body[-1] == BLANK:
        body.pop()
    if body:
        lines += [BLANK] + body
    if not keyboard:
        hint = _welcome_help_hint(message)
        lines += [BLANK, '[查看活动并报名](%s/activities)' % base,
                  '[发起活动](%s/activities/new)' % base, '[填写成分后查看群友](%s/welcome)' % base]
        if hint:
            lines.append(hint)
    return '\n'.join(lines)


def replace_button_links(text, keyboard):
    """Replace standalone entrances after validation; never rewrite admin prose."""
    if not isinstance(keyboard, dict) or not isinstance(keyboard.get('content'), dict):
        return text
    rows = keyboard['content'].get('rows')
    if not isinstance(rows, list):
        return text
    urls = set()
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get('buttons'), list):
            return text
        for button in row['buttons']:
            if not isinstance(button, dict) or not isinstance(button.get('action'), dict):
                return text
            action = button['action']
            if action.get('type') == 0 and isinstance(action.get('data'), str):
                urls.add(action['data'])
    if not urls:
        return text
    changed, lines = False, []
    for line in text.split('\n'):
        links = line.split(' · ')
        if not all(re.fullmatch(r'\[[^\]]+\]\(https?://[^\s]+\)', link) for link in links):
            lines.append(line)
            continue
        kept = [link for link in links if link[link.index('](')+2:-1] not in urls]
        if len(kept) == len(links):
            lines.append(line)
            continue
        changed = True
        if kept:
            lines.append(' · '.join(kept))
    if not changed:
        return text
    compact = [line for index, line in enumerate(lines) if line != BLANK or not index or lines[index-1] != BLANK]
    return re.sub(r'(?:\n\u200b)+$', '', '\n'.join(compact))


def render_keyboard(items):
    buttons = []
    for index, (label, data, jump) in enumerate(items[:10], 1):
        label = plain_text(label)
        buttons.append(dict(id=str(index), render_data=dict(label=label, visited_label=label, style=1 if index == 1 else 0),
                            action=dict(type=0 if jump else 1, permission=dict(type=2), data=jump or data,
                                        unsupport_tips=('当前客户端不支持此按钮，请更新 QQ 后打开入口。'
                                                        if jump else '请在群里 @ 机器人发送对应文字指令。'))))
    return dict(content=dict(rows=[dict(buttons=buttons[i:i+2]) for i in range(0, len(buttons), 2)]))


def render_welcome_keyboard(site):
    base = str(site).rstrip('/')
    return render_keyboard([('查看活动', '', base+'/activities'), ('发起活动', '', base+'/activities/new'),
                            ('填写成分', '', base+'/welcome'), ('使用帮助', '/帮助', '')])
