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

function signed(secret, body, ts = '1796119200') {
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

test('create post: next free slot with media links', async () => {
  const ctx = context({
    params: { resource: 'post', operation: 'create', accountIds: [1, 2], text: 'Hello', when: 'next_free',
      additionalFields: { mediaUrls: ['https://img.example/a.jpg'], firstComment: 'link', tag: 'News' } },
    answer: () => ({ statusCode: 201, body: { ids: [10, 11], posts: [] } }) });
  const out = await new MultiPush().execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { text: 'Hello', account_ids: [1, 2], next_free: true,
    media_urls: ['https://img.example/a.jpg'], first_comment: 'link', tag: 'News' });
  assert.equal(ctx.calls[0].method, 'POST');
  assert.deepEqual(out, [[{ json: { ids: [10, 11], posts: [] } }]]);
});

test('create post at a time', async () => {
  const ctx = context({ params: { resource: 'post', operation: 'create', accountIds: [1], text: 'a',
    when: 'at', at: '2026-12-01T10:00:00Z', additionalFields: {} },
  answer: () => ({ statusCode: 201, body: { ids: [1], posts: [] } }) });
  await new MultiPush().execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { text: 'a', account_ids: [1], at: '2026-12-01T10:00:00Z' });
});

test('a key without the scope shows our message', async () => {
  const ctx = context({ params: { resource: 'post', operation: 'create', accountIds: [1], text: 'x', when: 'draft', additionalFields: {} },
    answer: () => ({ statusCode: 403, body: { error: { code: 'forbidden', message: 'This key lacks the write scope.' } } }) });
  await assert.rejects(new MultiPush().execute.call(ctx), /This key lacks the write scope\./);
});

test('reply in the Inbox, approve a draft, get a post, list accounts', async () => {
  const cases = [
    [{ resource: 'inbox', operation: 'reply', itemId: 5, text: 'Thanks!', templateId: '' }, 'POST', '/inbox/5/reply', { text: 'Thanks!' }],
    [{ resource: 'inbox', operation: 'reply', itemId: 6, text: '', templateId: 2 }, 'POST', '/inbox/6/reply', { template: 2 }],
    [{ resource: 'draft', operation: 'approve', draftId: 9, text: '' }, 'POST', '/drafts/9/approve', {}],
    [{ resource: 'post', operation: 'get', postId: 7 }, 'GET', '/posts/7', undefined],
    [{ resource: 'account', operation: 'getAll' }, 'GET', '/accounts', undefined],
  ];
  for (const [params, method, path, body] of cases) {
    const ctx = context({ params, answer: () => ({ statusCode: 200, body: { accounts: [{ id: 1 }], post: { id: 7 } } }) });
    await new MultiPush().execute.call(ctx);
    assert.equal(ctx.calls[0].method, method, path);
    assert.equal(ctx.calls[0].url, API + path);
    assert.deepEqual(ctx.calls[0].body, body, path);
  }
});

test('a paused hook, or one for another event, does not count as existing', async () => {
  const hook = { id: 42, url: 'https://n8n.example/webhook/abc', events: ['post.published'], paused: false };
  const exists = (h, event = 'post.published') => methods.checkExists.call(context({
    params: { event }, staticData: { webhookId: 42, secret: 's' },
    answer: () => ({ statusCode: 200, body: { webhooks: [h] } }) }));
  assert.equal(await exists(hook), true);
  assert.equal(await exists({ ...hook, paused: true }), false);
  assert.equal(await exists(hook, 'post.failed'), false);
});

test('a request without a raw body gets 401, not a crash', async () => {
  const ctx = context({ params: { event: 'post.published' }, staticData: { secret: 'whsec_x' },
    request: { body: {}, headers: { 'x-multipush-timestamp': '1', 'x-multipush-signature': 'sha256=00' } } });
  const got = await new MultiPushTrigger().webhook.call(ctx);
  assert.equal(got.workflowData, undefined);
  assert.equal(ctx.response.code, 401);
});
