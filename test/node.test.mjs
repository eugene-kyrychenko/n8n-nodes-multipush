// Runs against the built dist/ (npm test builds first), with small fake n8n contexts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MultiPush } = require('../dist/nodes/MultiPush/MultiPush.node.js');
const { MultiPushTrigger } = require('../dist/nodes/MultiPush/MultiPushTrigger.node.js');

const API = 'https://multi-push.com/api/v1';

// answer(opts) -> {statusCode, body}; calls records every request
function context({ answer = () => ({ statusCode: 200, body: {} }), params = {}, staticData = {}, request } = {}) {
  const calls = [];
  const response = { code: 200, status(c) { this.code = c; return this; }, send() { return this; }, end() { return this; } };
  return {
    calls, response, staticData,
    getNode: () => ({ name: 'MultiPush', type: 'n8n-nodes-multipush.multiPush', typeVersion: 1 }),
    getNodeParameter: (name, i, fallback) => (name in params ? params[name] : fallback),
    getNodeWebhookUrl: () => 'https://n8n.example/webhook/abc',
    getWorkflowStaticData: () => staticData,
    getInputData: () => [{ json: {} }],
    continueOnFail: () => false,
    getRequestObject: () => request,
    getResponseObject: () => response,
    helpers: {
      httpRequestWithAuthentication: async (cred, opts) => { calls.push({ cred, ...opts }); return answer(opts); },
      returnJsonArray: (x) => (Array.isArray(x) ? x : [x]).map((json) => ({ json })),
    },
  };
}

const methods = new MultiPushTrigger().webhookMethods.default;

test('subscribing stores the hook id and secret', async () => {
  const ctx = context({ params: { event: 'post.published' },
    answer: () => ({ statusCode: 200, body: { id: 42, secret: 'whsec_x' } }) });
  assert.equal(await methods.create.call(ctx), true);
  assert.deepEqual(ctx.calls[0].body, { url: 'https://n8n.example/webhook/abc', events: ['post.published'] });
  assert.equal(ctx.calls[0].url, `${API}/webhooks`);
  assert.equal(ctx.calls[0].cred, 'multiPushApi');
  assert.deepEqual(ctx.staticData, { webhookId: 42, secret: 'whsec_x' });
});

test('a hook exists only when this URL and the stored id are listed', async () => {
  const listed = { statusCode: 200, body: { webhooks: [{ id: 42, url: 'https://n8n.example/webhook/abc', events: ['post.published'], paused: false }] } };
  assert.equal(await methods.checkExists.call(context({ params: { event: 'post.published' }, answer: () => listed, staticData: { webhookId: 42, secret: 's' } })), true);
  assert.equal(await methods.checkExists.call(context({ answer: () => listed, staticData: {} })), false);
  assert.equal(await methods.checkExists.call(context({ answer: () => listed, staticData: { webhookId: 7, secret: 's' } })), false);
});

test('unsubscribing a hook already gone counts as done', async () => {
  const ctx = context({ staticData: { webhookId: 42, secret: 's' },
    answer: () => ({ statusCode: 404, body: { error: { message: 'Webhook not found' } } }) });
  assert.equal(await methods.delete.call(ctx), true);
  assert.equal(ctx.calls[0].method, 'DELETE');
  assert.deepEqual(ctx.staticData, {});
});

function signed(secret, body, ts = String(Math.floor(Date.now() / 1000))) {
  const raw = Buffer.from(JSON.stringify(body));
  return { rawBody: raw, body, headers: {
    'x-multipush-timestamp': ts,
    'x-multipush-signature': 'sha256=' + createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex'),
  } };
}

test('a correctly signed event starts the workflow with its data', async () => {
  const body = { event: 'post.published', created_at: 1, data: { id: 7, text: 'hi' } };
  const ctx = context({ params: { event: 'post.published' }, staticData: { secret: 'whsec_x' }, request: signed('whsec_x', body) });
  const got = await new MultiPushTrigger().webhook.call(ctx);
  assert.deepEqual(got.workflowData, [[{ json: { id: 7, text: 'hi' } }]]);
});

test('a wrong signature gets 401 and starts nothing', async () => {
  const body = { event: 'post.published', data: {} };
  const ctx = context({ params: { event: 'post.published' }, staticData: { secret: 'whsec_x' }, request: signed('whsec_other', body) });
  const got = await new MultiPushTrigger().webhook.call(ctx);
  assert.equal(got.workflowData, undefined);
  assert.equal(got.noWebhookResponse, true);
  assert.equal(ctx.response.code, 401);
});

test('a missing signature gets 401', async () => {
  const ctx = context({ params: { event: 'post.published' }, staticData: { secret: 'whsec_x' },
    request: { rawBody: Buffer.from('{}'), body: {}, headers: {} } });
  const got = await new MultiPushTrigger().webhook.call(ctx);
  assert.equal(got.workflowData, undefined);
  assert.equal(ctx.response.code, 401);
});

test('the "test" event starts nothing', async () => {
  const body = { event: 'test', data: { message: 'A test from MultiPush.' } };
  const ctx = context({ params: { event: 'post.published' }, staticData: { secret: 'whsec_x' }, request: signed('whsec_x', body) });
  const got = await new MultiPushTrigger().webhook.call(ctx);
  assert.equal(got.workflowData, undefined);
});

const POST = { id: 7, account_id: 1, network: 'threads', text: 'hi', status: 'scheduled', tag: '',
  at: '2026-12-01T10:00:00+00:00', at_ts: 1, source: 'manual', permalink: '', error: '', thread: [],
  first_comment: '', poll: [], views: 0, likes: 0, replies: 0 };
const SIMPLE = { id: 7, account_id: 1, network: 'threads', status: 'scheduled', text: 'hi',
  at: '2026-12-01T10:00:00+00:00', permalink: '', error: '', tag: '', first_comment: '' };

test('create post: next free slot with media links, one item per post, simplified', async () => {
  const ctx = context({
    params: { resource: 'post', operation: 'create', accountIds: [1, 2], text: 'Hello', when: 'next_free', simplify: true,
      additionalFields: { mediaUrls: ['https://img.example/a.jpg'], firstComment: 'link', tag: 'News' } },
    answer: () => ({ statusCode: 201, body: { ids: [7, 8], posts: [POST, { ...POST, id: 8 }] } }) });
  const out = await new MultiPush().execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { text: 'Hello', account_ids: [1, 2], next_free: true,
    media_urls: ['https://img.example/a.jpg'], first_comment: 'link', tag: 'News' });
  assert.equal(ctx.calls[0].method, 'POST');
  assert.deepEqual(out, [[{ json: SIMPLE, pairedItem: 0 }, { json: { ...SIMPLE, id: 8 }, pairedItem: 0 }]]);
  assert.ok(Object.keys(SIMPLE).length <= 10);
});

test('create post at a time, raw output', async () => {
  const ctx = context({ params: { resource: 'post', operation: 'create', accountIds: [1], text: 'a',
    when: 'at', at: '2026-12-01T10:00:00Z', simplify: false, additionalFields: {} },
  answer: () => ({ statusCode: 201, body: { ids: [7], posts: [POST] } }) });
  const out = await new MultiPush().execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { text: 'a', account_ids: [1], at: '2026-12-01T10:00:00Z' });
  assert.deepEqual(out, [[{ json: POST, pairedItem: 0 }]]);
});

test('a key without the scope shows our message and how to fix it', async () => {
  const ctx = context({ params: { resource: 'post', operation: 'create', accountIds: [1], text: 'x', when: 'draft', additionalFields: {} },
    answer: () => ({ statusCode: 403, body: { error: { code: 'forbidden', message: 'This key lacks the write scope.' } } }) });
  await assert.rejects(new MultiPush().execute.call(ctx), (e) => {
    assert.match(e.message, /This key lacks the write scope\./);
    assert.match(e.description, /Settings → API/);
    assert.doesNotMatch(`${e.message} ${e.description}`, /\b(error|problem|failure|mistake)\b/i);
    return true;
  });
});

test('get, update and delete a post; get many with filters', async () => {
  const cases = [
    [{ resource: 'post', operation: 'get', postId: 7, simplify: true }, 'GET', '/posts/7', undefined, { post: POST }, [SIMPLE]],
    [{ resource: 'post', operation: 'update', postId: 7, simplify: true, updateFields: { text: 'new', at: '2026-12-02T10:00:00Z', tag: '', firstComment: 'c' } },
      'PATCH', '/posts/7', { text: 'new', at: '2026-12-02T10:00:00Z', first_comment: 'c' }, { post: POST }, [SIMPLE]],
    [{ resource: 'post', operation: 'delete', postId: 7 }, 'DELETE', '/posts/7', undefined, { deleted: 7 }, [{ deleted: true }]],
    [{ resource: 'post', operation: 'getAll', simplify: true, limit: 5, filters: { status: 'failed' } },
      'GET', '/posts?status=failed&limit=5', undefined, { posts: [POST] }, [SIMPLE]],
  ];
  for (const [params, method, path, body, answer, want] of cases) {
    const ctx = context({ params, answer: () => ({ statusCode: 200, body: answer }) });
    const out = await new MultiPush().execute.call(ctx);
    assert.equal(ctx.calls[0].method, method, path);
    assert.equal(ctx.calls[0].url, API + path);
    assert.deepEqual(ctx.calls[0].body, body, path);
    assert.deepEqual(out, [want.map((json) => ({ json, pairedItem: 0 }))], path);
  }
});

test('reply in the Inbox, approve a draft, list accounts', async () => {
  const cases = [
    [{ resource: 'inbox', operation: 'reply', itemId: 5, text: 'Thanks!', templateId: '' }, 'POST', '/inbox/5/reply', { text: 'Thanks!' }],
    [{ resource: 'inbox', operation: 'reply', itemId: 6, text: '', templateId: 2 }, 'POST', '/inbox/6/reply', { template: 2 }],
    [{ resource: 'draft', operation: 'approve', draftId: 9, text: '', simplify: true }, 'POST', '/drafts/9/approve', {}],
    [{ resource: 'account', operation: 'getAll' }, 'GET', '/accounts', undefined],
  ];
  for (const [params, method, path, body] of cases) {
    const ctx = context({ params, answer: () => ({ statusCode: 200, body: { accounts: [{ id: 1 }], post: POST, message: 'Scheduled.' } }) });
    await new MultiPush().execute.call(ctx);
    assert.equal(ctx.calls[0].method, method, path);
    assert.equal(ctx.calls[0].url, API + path);
    assert.deepEqual(ctx.calls[0].body, body, path);
  }
});

test('the post, Inbox item and draft pickers list from MultiPush', async () => {
  const node = new MultiPush();
  const ctx = context({ answer: (o) => ({ statusCode: 200, body: o.url.includes('/inbox')
    ? { inbox: [{ id: 5, author: 'ann', text: 'Try it' }], templates: [] }
    : o.url.includes('/drafts') ? { drafts: [{ id: 9, network: 'x', text: 'Draft' }] }
      : { posts: [{ id: 7, network: 'threads', status: 'scheduled', text: 'Hello' }] } }) });
  assert.deepEqual((await node.methods.listSearch.searchPosts.call(ctx)).results, [{ name: 'Threads (scheduled): Hello', value: '7' }]);
  assert.deepEqual((await node.methods.listSearch.searchInbox.call(ctx)).results, [{ name: '@ann: Try it', value: '5' }]);
  assert.deepEqual((await node.methods.listSearch.searchDrafts.call(ctx)).results, [{ name: 'X: Draft', value: '9' }]);
});

test('UI copy follows n8n UX rules: actions without articles, booleans start with "Whether"', () => {
  for (const node of [new MultiPush(), new MultiPushTrigger()]) {
    const walk = (props) => props.flatMap((p) => [p, ...walk(p.options ?? []).filter((o) => o.displayName), ...walk(p.values ?? [])]);
    for (const p of walk(node.description.properties)) {
      for (const o of p.options ?? []) {
        if (o.action) assert.doesNotMatch(o.action, /\b(a|an|the)\b/, o.action);
      }
      if (p.type === 'boolean') assert.match(p.description ?? '', /^Whether /, p.name);
    }
  }
});

test('a delivery older than 5 minutes gets 401, even when signed', async () => {
  const body = { event: 'post.published', data: { id: 7 } };
  const old = String(Math.floor(Date.now() / 1000) - 301);
  const ctx = context({ params: { event: 'post.published' }, staticData: { secret: 'whsec_x' }, request: signed('whsec_x', body, old) });
  const got = await new MultiPushTrigger().webhook.call(ctx);
  assert.equal(got.workflowData, undefined);
  assert.equal(ctx.response.code, 401);
});
