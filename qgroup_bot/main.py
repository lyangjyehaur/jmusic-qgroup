#!/usr/bin/env python3
"""qgroup-bot: standalone QQ group bot (WebSocket events + outbox delivery).

    python3 -m qgroup_bot.main

Requires ``websockets`` (the web service itself has no third-party deps).
Active pushes are plain HTTP, so outbox delivery keeps working even when the
WebSocket is disconnected. Passive replies need a live WebSocket.
"""
import asyncio
import hashlib
import json
import logging
import os
import re
import signal
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from qgroup_core import bot_settings, bot_groups, bot_outbox, storage

from .api import QQBotAPI
from .config import Config
from .ownership import BotOwnership
from .replies import COMMANDS, answer, answer_markdown, parse, read_db
from .worker import OutboxWorker
from .abbreviation_delivery import AbbreviationDelivery, Page
from .abbreviation_input import extract_argument, has_quote, query_argument, quoted_texts
from . import markdown as md
from . import observability as obs


def ws_connect():
    """Late import so configuration errors are reported before dependency errors."""
    try:
        from websockets.asyncio.client import connect
    except ImportError:
        try:
            from websockets import connect
        except ImportError:
            raise RuntimeError('缺少依賴：請執行 pip install websockets')
    return connect


MENTION = re.compile(r'<@!?([A-Za-z0-9_-]+)>|<qqbot-at-user id="([A-Za-z0-9_-]+)"[^>]*>')
EVERYONE_MENTION = re.compile(
    r'<qqbot-at-everyone\b[^>]*>|<@!?(?:all|everyone)>'
    r'|[@＠](?:全体成员|全體成員|全员|全員|全体|全體)'
    r'|(?<!\w)@(?:all|everyone)\b', re.IGNORECASE)


def _markdown_reply(db, command, argument, config):
    """Best-effort rich reply; any problem keeps the existing plain text.

    The plain-text answer is always produced first and stays available, so a
    renderer bug, a control character or an unreported link host can only
    remove the extra formatting, never take the reply down.
    """
    if not getattr(config, 'markdown_replies', False):
        return None
    try:
        value = answer_markdown(db, command, argument)
        if value is None:
            return None
        problem = md.content_problem(value, getattr(config, 'allowed_link_hosts', ()))
        if problem:
            obs.event('reply_markdown_fallback', reason=problem)
            return None
        return value
    except Exception as exc:
        obs.event('reply_markdown_fallback', level=logging.WARNING,
                  **obs.error_fields(exc))
        return None


def normalize_content(content):
    """Strip platform mention markup so the same @ is not counted twice."""
    return MENTION.sub(' ', str(content or '')).strip()


def group_command(payload):
    content = normalize_content(payload.get('content'))
    command, argument = parse(content.replace('\r', ' ').replace('\n', ' '))
    if content and command != '缩写':
        return command, argument
    if command == '缩写' and argument:
        return command, query_argument(argument)
    texts = quoted_texts(payload)
    if texts is not None:
        return '缩写', extract_argument(texts)
    return command, argument


def mentions_bot(mentions, bot_id, content):
    """is_you is not guaranteed on GROUP_MESSAGE_CREATE; check the User id too."""
    for item in mentions or []:
        if not isinstance(item, dict):
            continue
        if item.get('is_you') is True:
            return True
        if bot_id and item.get('id') == bot_id:
            return True
    if bot_id:
        for match in MENTION.finditer(str(content or '')):
            if bot_id in match.groups():
                return True
    return False


def union_diagnostics(author, config):
    """Observe the platform's cross-app identity without logging its value.

    QQ only fills ``author.union_openid`` after the Union_openid binding is
    approved, so an empty field is a platform state, not a code defect. A
    site-side match is reported as a boolean; raw identifiers stay out of logs.
    """
    author = author if isinstance(author, dict) else {}
    raw = author.get('union_openid')
    value = raw.strip() if isinstance(raw, str) else ''
    account = author.get('union_user_account')
    fields = dict(union_openid_present=bool(value), union_openid_len=len(value),
                  union_user_account_present=isinstance(account, str) and bool(account.strip()))
    if not value:
        return fields
    fields['union_openid_ref'] = obs.reference(value)
    try:
        db = read_db(config.db)
        try:
            hit = db.execute('SELECT 1 FROM external_unionids WHERE union_id=? LIMIT 1',
                             (value,)).fetchone()
            fields['unionid_matches_site'] = bool(hit)
        finally:
            db.close()
    except Exception as exc:
        # Older schemas lack the table; observation must never block a message.
        fields['unionid_lookup'] = 'unavailable'
        fields['unionid_lookup_error'] = type(exc).__name__
    return fields


class Bot:
    def __init__(self, config):
        self.config = config
        self.api = QQBotAPI(config)
        self.worker = OutboxWorker(config, self.api)
        self.seen = {}          # message ids, 10 minutes
        self.seen_fp = {}       # event fingerprints, 30 seconds
        self.seen_interactions = {}   # interaction ids, 10 minutes
        self.seen_memberships = {}    # hashed member events, 1 hour
        self.session_id = None
        self.bot_id = None
        self.last_seq = None
        self.last_ack = None
        self.last_ready = None
        self.last_poll = None
        self.reconnects = 0
        self.heartbeat_task = None
        self.stopping = False
        # The admin DB policy is the single source of truth. Keep the resolved
        # value so health state and panel registration never report the boot
        # environment instead of the policy actually in effect.
        self.resolved_dry_run = None
        self.panels_done = False
        self.group_seen = {}
        self._abbreviation_delivery = None
        self.abbreviation_tasks = set()
        self.abbreviation_io_lock = None

    @property
    def abbreviation_delivery(self):
        if self._abbreviation_delivery is None:
            self._abbreviation_delivery = AbbreviationDelivery(
                Path(self.config.db).parent / 'bot-abbreviation-results',
                getattr(self.config, 'abbreviation_page_bytes', 2000))
        return self._abbreviation_delivery

    def _abbreviation_lock(self):
        if self.abbreviation_io_lock is None:
            self.abbreviation_io_lock = asyncio.Lock()
        return self.abbreviation_io_lock

    def _abbreviation_dispatch(self, message):
        payload = message.get('d') or {}
        if message.get('t') == 'INTERACTION_CREATE':
            content = ((payload.get('data') or {}).get('resolved') or {}).get('button_data')
        elif message.get('t') in ('GROUP_AT_MESSAGE_CREATE', 'GROUP_MESSAGE_CREATE'):
            content = payload.get('content')
            if not normalize_content(content) and has_quote(payload):
                return True
        else:
            return False
        return parse(str(content or ''))[0] == '缩写'

    def _start_abbreviation_dispatch(self, ws, message):
        # Bound jobs waiting for routing/sending as well as network work.
        if len(self.abbreviation_tasks) >= 16:
            obs.event('abbreviation_dispatch_overloaded')
            return
        task = asyncio.create_task(self.handle_dispatch(ws, message))
        self.abbreviation_tasks.add(task)

        def finished(task):
            self.abbreviation_tasks.discard(task)
            if not task.cancelled() and task.exception():
                obs.event('abbreviation_dispatch_failed', **obs.error_fields(task.exception()))
        task.add_done_callback(finished)

    def record_group(self, group_id, event_type=None, reason=None):
        """Store routing diagnostics only, never chat content or member IDs."""
        try:
            with storage.connect(self.config.db) as db:
                if event_type:
                    bot_groups.observe(db, group_id, event_type)
                if reason:
                    bot_groups.ignored(db, group_id, reason)
        except Exception as exc:
            obs.event('group_observation_unavailable', level=logging.DEBUG,
                      error_type=type(exc).__name__)

    def reply_group_allowed(self, group_id):
        try:
            db = read_db(self.config.db)
            try:
                policy = bot_settings.read(db, worker=True)['config']
            finally:
                db.close()
            return bot_groups.reply_allowed(policy, group_id, self.config.group)
        except Exception as exc:
            obs.event('group_policy_unavailable', level=logging.WARNING,
                      error_type=type(exc).__name__)
            return False

    def resolve_dry_run(self):
        """Same merge as _reply / worker: DB wins, env is the 'inherit' default."""
        try:
            db = read_db(self.config.db)
            try:
                override = bot_settings.read(db, worker=True)['config'].get('dry_run')
            finally:
                db.close()
            return self.config.dry_run if override is None else bool(override)
        except Exception as exc:
            # Older schemas have no bot_settings table; never block the loop
            # or spam the log on every poll before the migration is applied.
            obs.event('policy_resolve_fallback', level=logging.DEBUG,
                      error_type=type(exc).__name__)
            return self.config.dry_run

    async def refresh_policy(self):
        self.resolved_dry_run = await asyncio.to_thread(self.resolve_dry_run)
        return self.resolved_dry_run

    async def sync_panels(self):
        """Register panels when the live policy switches to real sending."""
        if not getattr(self.config, 'setup_panels', False):
            return
        if self.resolved_dry_run is None:
            await self.refresh_policy()
        if self.resolved_dry_run:
            # Re-arm so switching back to real sending registers again.
            self.panels_done = False
            return
        if self.panels_done:
            return
        try:
            await asyncio.to_thread(self.api.setup_panels, COMMANDS, self.config.group)
            self.panels_done = True
            obs.event('panels_registered')
        except Exception as exc:
            obs.event('panels_failed', level=logging.WARNING, **obs.error_fields(exc))

    def health_path(self):
        default = Path(self.config.db).parent / 'bot-logs'
        return Path(getattr(self.config, 'log_dir', default)) / 'bot-health.json'

    def write_health(self):
        """Private, bounded state for the container healthcheck."""
        try:
            path = self.health_path()
            path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            state = dict(dry_run=(self.config.dry_run if self.resolved_dry_run is None
                                 else self.resolved_dry_run),
                         deployment_dry_run=self.config.dry_run,
                         policy_resolved=self.resolved_dry_run is not None,
                         last_ack=self.last_ack, last_ready=self.last_ready,
                         last_poll=self.last_poll, reconnects=self.reconnects,
                         updated_at=time.time())
            raw = json.dumps(state, separators=(',', ':')).encode('utf-8')
            fd = os.open(path, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
            try:
                os.write(fd, raw)
            finally:
                os.close(fd)
        except OSError as exc:
            obs.event('health_state_unavailable', level=logging.WARNING, **obs.error_fields(exc))

    def duplicate(self, message_id, fingerprint=''):
        """One @ can arrive as both GROUP_AT_MESSAGE_CREATE and
        GROUP_MESSAGE_CREATE. The fingerprint includes the platform timestamp,
        so asking the same question again is a new message, not a duplicate.
        """
        stamp = time.time()
        for key, value in list(self.seen.items()):
            if stamp - value > 600:
                self.seen.pop(key, None)
        for key, value in list(self.seen_fp.items()):
            if stamp - value > 30:
                self.seen_fp.pop(key, None)
        fp_key = hashlib.sha256(fingerprint.encode('utf-8')).hexdigest() \
            if fingerprint else ''
        hit = bool((message_id and message_id in self.seen)
                   or (fp_key and fp_key in self.seen_fp))
        if message_id:
            self.seen[message_id] = stamp
        if fp_key:
            self.seen_fp[fp_key] = stamp
        return hit

    def remember_interaction(self, interaction_id):
        """A platform interaction may only be ACKed once."""
        stamp = time.time()
        for key, value in list(self.seen_interactions.items()):
            if stamp - value > 600:
                self.seen_interactions.pop(key, None)
        if not isinstance(interaction_id, str) or not interaction_id:
            return True
        if interaction_id in self.seen_interactions:
            return False
        self.seen_interactions[interaction_id] = stamp
        return True

    def remember_membership(self, group_id, member_id, timestamp):
        """Deduplicate replayed membership events without retaining OpenIDs."""
        stamp = time.time()
        for key, value in list(self.seen_memberships.items()):
            if stamp - value > 3600:
                self.seen_memberships.pop(key, None)
        key = hashlib.sha256(json.dumps(
            [group_id, member_id, timestamp], separators=(',', ':')).encode('utf-8')).hexdigest()
        if key in self.seen_memberships:
            return False
        self.seen_memberships[key] = stamp
        return True

    def welcome_member(self, group_id, member_id):
        """Send one active welcome without retaining the member OpenID."""
        if not bot_groups.valid_id(group_id) or not bot_groups.valid_id(member_id):
            return
        with storage.connect(self.config.db) as db:
            policy = bot_settings.read(db, worker=True)['config']
        if not bot_groups.welcome_allowed(policy, group_id, self.config.group):
            obs.event('welcome_skipped', reason='welcome_disabled', group_ref=obs.reference(group_id))
            return
        dry_run = self.config.dry_run if policy['dry_run'] is None else policy['dry_run']
        if dry_run:
            obs.event('welcome_simulated', group_ref=obs.reference(group_id))
            return
        if self.worker._read_authorization_block(group_id):
            obs.event('welcome_skipped', reason='push_not_authorized', group_ref=obs.reference(group_id))
            return
        mention = ('<qqbot-at-user id="%s" />' % member_id
                   if policy['welcome_mention'] else '')
        text = md.render_welcome_text(policy['welcome_message'], mention, policy['welcome_title'])
        if (not text.strip() or len(text) > 4000
                or any(ord(char) < 32 and char not in '\n\t' for char in text)
                or md.has_unapproved_link(text, getattr(self.config, 'allowed_link_hosts', ()))):
            obs.event('welcome_skipped', reason='invalid_content', group_ref=obs.reference(group_id))
            return
        with storage.connect(self.config.db) as db:
            db.execute('BEGIN IMMEDIATE')
            latest = bot_settings.read(db, worker=True)['config']
            current_dry = self.config.dry_run if latest['dry_run'] is None else latest['dry_run']
            if not bot_groups.welcome_allowed(latest, group_id, self.config.group) or current_dry:
                obs.event('welcome_skipped', reason='policy_changed', group_ref=obs.reference(group_id))
                return
            postpone = bot_settings.reserve_send(db, latest, datetime.now(timezone.utc))
        if postpone:
            obs.event('welcome_skipped', reason='send_window', group_ref=obs.reference(group_id))
            return
        # Keep destination checks when buttons replace the visible links.
        rich = md.render_welcome(policy['welcome_message'], bot_outbox.base_url(), mention,
                                 title=policy['welcome_title'])
        markdown = (rich if getattr(self.config, 'markdown_replies', False)
                    and not md.content_problem(
                        rich, getattr(self.config, 'allowed_link_hosts', ())) else None)
        if markdown and getattr(self.config, 'keyboard', False):
            markdown = md.render_welcome(policy['welcome_message'], bot_outbox.base_url(), mention,
                                         title=policy['welcome_title'], keyboard=True)
        keyboard = (md.render_welcome_keyboard(bot_outbox.base_url())
                    if getattr(self.config, 'keyboard', False) and markdown else None)
        ok, code, _data = self.api.reply_group(
            group_id, text, markdown=markdown, keyboard=keyboard)
        obs.event('welcome_sent' if ok else 'welcome_failed', api_code=code,
                  group_ref=obs.reference(group_id))
        if not ok:
            self.worker._record_rejection(code, group_id)

    async def poll_loop(self):
        while not self.stopping:
            try:
                await self.refresh_policy()
                await self.sync_panels()
                result = await asyncio.to_thread(self.worker.poll_once)
                self.last_poll = time.time()
                self.write_health()
                if result['claimed']:
                    obs.event('poll_completed', **result)
            except Exception as exc:
                obs.event('poll_failed', level=logging.ERROR, **obs.error_fields(exc))
            await asyncio.sleep(self.config.poll_interval)

    async def handle_dispatch(self, ws, message):
        payload = message.get('d') or {}
        author = payload.get('author') or {}
        with obs.scope(trace_id=obs.trace_id(), input_ref=obs.reference(payload.get('id') or message.get('id')),
                       platform_event_ref=obs.reference(message.get('id')),
                       group_ref=obs.reference(payload.get('group_openid')),
                       sender_ref=obs.reference(author.get('member_openid') or author.get('id'))):
            await self._handle_dispatch(ws, message)

    async def _handle_dispatch(self, ws, message):
        event_type = message.get('t')
        payload = message.get('d') or {}
        event_id = message.get('id')
        group_id = payload.get('group_openid')
        if bot_groups.valid_id(group_id) and event_type != 'INTERACTION_CREATE':
            # Group-wide events can be noisy; an @ or membership change always
            # refreshes discovery, ordinary messages at most once a minute.
            stamp = time.monotonic()
            important = event_type != 'GROUP_MESSAGE_CREATE' or mentions_bot(
                payload.get('mentions') or [], self.bot_id, payload.get('content'))
            if important or stamp - self.group_seen.get(group_id, -60) >= 60:
                self.group_seen[group_id] = stamp
                if len(self.group_seen) > 500:
                    self.group_seen.pop(next(iter(self.group_seen)))
                await asyncio.to_thread(self.record_group, group_id, event_type)
        if self.config.verbose_events:
            # INFO is the configured level. Never dump group text or identities.
            obs.event('platform_event', event_type=event_type, payload_fields=sorted(payload)[:40])
        if event_type == 'READY':
            self.session_id = payload.get('session_id') or self.session_id
            self.bot_id = (payload.get('user') or {}).get('id') or self.bot_id
            self.last_ready = time.time()
            self.write_health()
            obs.event('websocket_ready', session_ref=obs.reference(self.session_id),
                      bot_id_ref=obs.reference(self.bot_id))
            return
        if event_type == 'RESUMED':
            self.last_ready = time.time()
            self.write_health()
            obs.event('websocket_resumed')
            return
        if event_type == 'GROUP_ADD_ROBOT':
            obs.event('group_added')
            return
        if event_type == 'GROUP_DEL_ROBOT':
            obs.event('group_removed', level=logging.WARNING)
            return
        if event_type == 'GROUP_MEMBER_ADD':
            member_id = payload.get('member_openid')
            timestamp = payload.get('timestamp')
            if (not bot_groups.valid_id(member_id) or type(timestamp) is not int or timestamp < 1):
                obs.event('welcome_ignored', reason='invalid_member_event',
                          group_ref=obs.reference(group_id))
                return
            if not self.remember_membership(group_id, member_id, timestamp):
                obs.event('welcome_ignored', reason='duplicate', group_ref=obs.reference(group_id))
                return
            await asyncio.to_thread(self.welcome_member, group_id, member_id)
            return
        if event_type in ('GROUP_MSG_REJECT', 'GROUP_MSG_RECEIVE', 'C2C_MSG_REJECT', 'C2C_MSG_RECEIVE'):
            obs.event('push_authorization_changed', event_type=event_type,
                      group_ref=obs.reference(payload.get('group_openid')))
            return
        if event_type == 'INTERACTION_CREATE':
            inner = payload.get('data') or {}
            interaction_type = payload.get('type', inner.get('type'))
            interaction_id = payload.get('id')
            if interaction_type not in (11, 12):
                # 18/19/20 are authorization events, not button callbacks.
                obs.event('interaction_authorization', interaction_type=interaction_type,
                          scene=payload.get('scene'), chat_type=payload.get('chat_type'))
                return
            if not self.remember_interaction(interaction_id):
                obs.event('interaction_ignored', reason='duplicate',
                          interaction_type=interaction_type)
                return
            # ACK within the platform's short callback window, before business work.
            try:
                await asyncio.to_thread(self.api.ack_interaction, interaction_id, 0)
            except Exception as exc:
                obs.event('interaction_ack_failed', level=logging.WARNING, **obs.error_fields(exc))
            obs.event('interaction_received', interaction_type=interaction_type,
                      scene=payload.get('scene'))
            await asyncio.to_thread(self.record_group, group_id, event_type)
            if not await asyncio.to_thread(self.reply_group_allowed, group_id):
                obs.event('message_ignored', reason='group_not_allowed')
                await asyncio.to_thread(self.record_group, group_id, reason='group_not_allowed')
                return
            resolved = inner.get('resolved') or {}
            command, argument = parse(resolved.get('button_data') or '')
            obs.event('command_parsed', source='button', command=command or 'unknown',
                      argument_ref=obs.reference(argument))
            # d.id is msg_id/interaction_id; the outer id is the reply event_id.
            await self.reply(ws, payload.get('group_openid'), command, argument,
                             event_id=event_id)
            return
        if event_type not in ('GROUP_AT_MESSAGE_CREATE', 'GROUP_MESSAGE_CREATE'):
            return
        mentions = payload.get('mentions') or []
        mentioned = mentions_bot(mentions, self.bot_id, payload.get('content'))
        mentions_everyone = (payload.get('mention_everyone') is True or
                             bool(EVERYONE_MENTION.search(str(payload.get('content') or ''))) or
                             any(isinstance(item,dict) and item.get('id') in ('all','everyone')
                                 for item in mentions))
        everyone = ('missing' if 'mention_everyone' not in payload else
                    str(payload['mention_everyone']).lower() if type(payload['mention_everyone']) is bool else 'invalid')
        obs.event('message_received', event_type=event_type, mentions_bot=mentioned,
                  mention_everyone=everyone, mention_count=len(mentions) if isinstance(mentions,list) else None,
                  mentions_everyone=mentions_everyone,
                  **union_diagnostics(payload.get('author') or {}, self.config))
        author = payload.get('author') or {}
        if author.get('bot'):
            obs.event('message_ignored', reason='bot_author')
            return
        if mentions_everyone:
            obs.event('message_ignored', reason='everyone_mention')
            return
        # @everyone can also arrive as GROUP_AT_MESSAGE_CREATE. The event
        # name alone is insufficient evidence that this bot was addressed.
        if not mentioned:
            obs.event('message_ignored', reason='not_addressed')
            return
        if not await asyncio.to_thread(self.reply_group_allowed, group_id):
            obs.event('message_ignored', reason='group_not_allowed')
            await asyncio.to_thread(self.record_group, group_id, reason='group_not_allowed')
            return
        message_id = payload.get('id')
        content = str(payload.get('content') or '')
        command, argument = group_command(payload)
        fingerprint = '%s|%s|%s|%s' % (
            payload.get('group_openid') or '',
            author.get('id') or author.get('member_openid') or '',
            normalize_content(content) + ('|'+str(obs.reference(json.dumps(
                payload.get('msg_elements'), sort_keys=True))) if has_quote(payload) else ''),
            payload.get('timestamp') or message_id or '')
        if self.duplicate(message_id, fingerprint):
            obs.event('message_ignored', reason='duplicate', fingerprint_ref=obs.reference(fingerprint))
            await asyncio.to_thread(self.record_group, group_id, reason='duplicate')
            return
        obs.event('command_parsed', source='message', command=command or 'unknown',
                  argument_ref=obs.reference(argument), fingerprint_ref=obs.reference(fingerprint),
                  **obs.text_fields(content, self.config))
        await self.reply(ws, payload.get('group_openid'), command, argument,
                         msg_id=message_id)

    async def reply(self, ws, group_openid, command, argument, *, msg_id=None, event_id=None):
        with obs.scope(trace_id=obs.trace_id(), group_ref=obs.reference(group_openid),
                       command=command or 'unknown'):
            await self._reply(ws, group_openid, command, argument, msg_id=msg_id, event_id=event_id)

    async def _reply(self, ws, group_openid, command, argument, *, msg_id=None, event_id=None):
        group = group_openid
        started = time.monotonic()
        try:
            db = read_db(self.config.db)
            try:
                policy = bot_settings.read(db, worker=True)['config']
                if not bot_groups.reply_allowed(policy, group, self.config.group):
                    obs.event('reply_skipped', reason='group_not_allowed')
                    await asyncio.to_thread(self.record_group, group, reason='group_not_allowed')
                    return
                if not policy['replies_enabled']:
                    obs.event('reply_skipped', reason='replies_disabled')
                    await asyncio.to_thread(self.record_group, group, reason='replies_disabled')
                    return
                if command != '缩写':
                    text, keyboard = answer(db, command, argument)
                    markdown = _markdown_reply(db, command, argument, self.config)
            finally:
                db.close()
            if command == '缩写':
                # External I/O must not hold a DB handle or block QQ heartbeats.
                async with self._abbreviation_lock():
                    page = await asyncio.to_thread(self.abbreviation_delivery.continuation, group, argument)
                if page is None:
                    text, keyboard = await asyncio.to_thread(answer, None, command, argument)
                    page = Page(text)
                else:
                    text, keyboard = page.text, None
                markdown = None
            if not markdown and md.has_unapproved_link(
                    text, getattr(self.config, 'allowed_link_hosts', ())):
                obs.event('reply_skipped', reason='unreported_link_host')
                return
            obs.event('reply_prepared', msg_type=2 if markdown else 0,
                      keyboard=bool(keyboard),
                      **obs.text_fields(markdown or text, self.config))
            dry_run = self.config.dry_run if policy['dry_run'] is None else policy['dry_run']
            if dry_run:
                obs.event('reply_simulated', sent=False, policy_dry_run=policy['dry_run'],
                          elapsed_ms=round((time.monotonic()-started)*1000))
                await asyncio.to_thread(self.record_group, group, reason='dry_run')
                return
            obs.event('reply_sending', mode='message' if msg_id else 'interaction', seq=1)
            kwargs = dict(msg_id=msg_id, event_id=event_id, seq=1, keyboard=keyboard)
            # Keep the legacy call signature byte-for-byte when Markdown is off.
            if markdown:
                kwargs['markdown'] = markdown
            if command == '缩写':
                # Wait on the event loop rather than occupying executor
                # threads behind the synchronous delivery/file lock.
                async with self._abbreviation_lock():
                    ok, code, data = await asyncio.to_thread(
                        self.abbreviation_delivery.send, self.api, group, page,
                        msg_id=msg_id, event_id=event_id)
            else:
                ok, code, data = await asyncio.to_thread(
                    self.api.reply_group, group, text, **kwargs)
            if not ok and markdown and type(code) is int and code in md.MARKDOWN_REJECTION_CODES:
                # Log only: auto-resending could duplicate a message the
                # platform actually accepted. Turn the opt-in off to recover.
                obs.event('reply_markdown_rejected', level=logging.WARNING, api_code=code)
            if not ok:
                obs.event('reply_failed', level=logging.WARNING, api_code=code if type(code) is int else None,
                          elapsed_ms=round((time.monotonic()-started)*1000))
            else:
                obs.event('reply_sent', sent_ref=obs.sent_reference(data),
                          elapsed_ms=round((time.monotonic()-started)*1000))
        except Exception as exc:
            obs.event('reply_failed', level=logging.ERROR, elapsed_ms=round((time.monotonic()-started)*1000),
                      **obs.error_fields(exc))

    async def heartbeat(self, ws, interval, state):
        """Cancel a stale heartbeat on reconnect; force a reconnect if ACKs stop."""
        wait = max(interval / 1000 * 0.9, 1)
        limit = max(interval / 1000 * 3, 120)
        try:
            while not self.stopping:
                await asyncio.sleep(wait)
                await ws.send(json.dumps({'op': 1, 'd': state['s']}))
                if self.last_ack and time.time() - self.last_ack > limit:
                    obs.event('heartbeat_ack_timeout', level=logging.WARNING,
                              seconds_since_ack=round(time.time() - self.last_ack))
                    await ws.close()
                    return
        except asyncio.CancelledError:
            return
        except Exception:
            return

    async def websocket_loop(self):
        ws_url = await asyncio.to_thread(self.api.gateway)
        obs.event('websocket_connecting', gateway_host=urlsplit(ws_url).hostname,
                  api_host=urlsplit(self.api.base).hostname)
        state = {'s': self.last_seq}
        connect = ws_connect()
        if self.heartbeat_task and not self.heartbeat_task.done():
            self.heartbeat_task.cancel()
        async with connect(ws_url, open_timeout=20, ping_interval=None) as ws:
            async for raw in ws:
                if self.stopping:
                    break
                try:
                    message = json.loads(raw)
                except json.JSONDecodeError:
                    obs.event('platform_frame_invalid', level=logging.WARNING, reason='invalid_json')
                    continue
                if message.get('s') is not None:
                    state['s'] = message['s']
                    self.last_seq = message['s']
                op = message.get('op')
                if op == 10:
                    interval = (message.get('d') or {}).get('heartbeat_interval', 45000)
                    if self.session_id and self.last_seq is not None:
                        await ws.send(json.dumps({'op': 6, 'd': {
                            'token': self.api.auth(), 'session_id': self.session_id,
                            'seq': self.last_seq}}))
                        obs.event('websocket_resuming', session_ref=obs.reference(self.session_id))
                    else:
                        await ws.send(json.dumps({
                            'op': 2,
                            'd': {
                                'token': self.api.auth(),
                                'intents': self.config.intents,
                                'shard': [0, 1],
                                'properties': {'$os': 'linux', '$browser': 'qgroup-bot',
                                               '$device': 'qgroup-bot'},
                            },
                        }))
                        obs.event('websocket_identified', intents=self.config.intents)
                    self.heartbeat_task = asyncio.create_task(self.heartbeat(ws, interval, state))
                elif op == 11:
                    self.last_ack = time.time()
                    self.write_health()
                    obs.event('heartbeat_ack')
                elif op == 1:
                    # Server requesting an immediate heartbeat.
                    await ws.send(json.dumps({'op': 1, 'd': state['s']}))
                    obs.event('heartbeat_requested')
                elif op == 9:
                    # Official docs do not define d; drop the session and Identify.
                    self.session_id = None
                    self.last_seq = None
                    obs.event('websocket_invalid_session', level=logging.WARNING)
                    return
                elif op == 7:
                    obs.event('websocket_reconnect_requested')
                    return
                elif op == 0:
                    if self._abbreviation_dispatch(message):
                        self._start_abbreviation_dispatch(ws, message)
                    else:
                        await self.handle_dispatch(ws, message)

    async def run(self):
        await self.refresh_policy()
        obs.event('bot_started', dry_run=self.resolved_dry_run,
                  deployment_dry_run=self.config.dry_run,
                  group_ref=obs.reference(self.config.group),
                  poll_interval=self.config.poll_interval, batch=self.config.batch)
        self.write_health()
        await self.sync_panels()
        asyncio.create_task(self.poll_loop())
        delay = 2
        while not self.stopping:
            try:
                await self.websocket_loop()
                delay = 2
            except asyncio.CancelledError:
                break
            except Exception as exc:
                self.reconnects += 1
                self.write_health()
                obs.event('websocket_disconnected', level=logging.WARNING, reconnect_in_seconds=delay,
                          reconnects=self.reconnects, **obs.error_fields(exc))
                if self.reconnects >= 3:
                    # Resume repeatedly failing: start with a fresh Identify.
                    self.session_id = None
                    self.last_seq = None
            await asyncio.sleep(delay)
            delay = min(delay * 2, 60)


def main():
    logging.basicConfig(level=logging.INFO,
                        format='%(asctime)sZ %(levelname)s %(message)s')
    logging.Formatter.converter = time.gmtime
    config = Config()
    problems = config.validate()
    if problems:
        for problem in problems:
            print('設定錯誤：' + problem, file=sys.stderr)
        return 2
    obs.configure(config)
    try:
        ws_connect()
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    try:
        owner = BotOwnership(config.db)
        try:
            owner.check_pending()
        except Exception:
            owner.close()
            raise
    except Exception as exc:
        obs.event('bot_startup_refused', **obs.error_fields(exc))
        return 2
    try:
        return _run_owned(config, owner)
    finally:
        owner.close()


def _run_owned(config, owner):
    bot = Bot(config)
    raw_http = bot.api.http_json

    def owned_http(*args, **kwargs):
        owner.check()
        if bot.stopping:
            raise RuntimeError('Bot stopping')
        return raw_http(*args, **kwargs)

    bot.api.http_json = owned_http
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    run_task = loop.create_task(bot.run())

    def shutdown():
        bot.stopping = True
        run_task.cancel()

    for signum in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(signum, shutdown)
        except NotImplementedError:
            pass
    try:
        loop.run_until_complete(run_task)
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    finally:
        bot.stopping = True
        if bot.heartbeat_task:
            bot.heartbeat_task.cancel()
        pending = list(asyncio.all_tasks(loop))
        for task in pending:
            task.cancel()
        if pending:
            loop.run_until_complete(asyncio.gather(*pending, return_exceptions=True))
        obs.event('bot_stopping')
        loop.run_until_complete(loop.shutdown_default_executor())
        loop.close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
