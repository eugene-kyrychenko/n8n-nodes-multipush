# n8n-nodes-multipush

[MultiPush](https://multi-push.com) for n8n: schedule posts to Facebook, Instagram, X, Threads,
LinkedIn and Bluesky from any workflow, and start workflows the moment a post goes out, fails,
an account needs to sign in again, or a reply draft waits in the Inbox.

## Nodes

- **MultiPush Trigger** (instant): Post Published, Post Failed, Account Needs Sign-In, New
  Inbox Item. When the workflow is activated it subscribes with `POST /api/v1/webhooks`; when
  it is deactivated it unsubscribes. Every delivery's `X-MultiPush-Signature` is checked with
  the secret MultiPush gave at subscribe; an unsigned or wrongly signed request gets 401 and
  starts nothing.
- **MultiPush** (usable as an AI agent tool):
  - Post: Create (next free slot, a time, a draft or now, with photo and video links), Get,
    Get Many, Update, Delete.
  - Inbox Item: Reply (the drafted reply as it is, new text, or a saved template).
  - Draft: Approve (it takes the next free slot).
  - Account: Get Many.

  Posts come out with the 10 most used fields; turn off 'Simplify' for all of them.

## Credentials

1. In MultiPush, open Settings → API and make a key.
2. Give it the scopes the workflow needs: `read` (triggers, Get), `write` (create, update,
   delete, approve), `reply` (Inbox replies), `publish_now` (only for "Publish Now").
3. In n8n, add a "MultiPush API" credential and paste the key. n8n checks it right away.

## Example workflows

- **Blog post → social posts:** RSS Feed Trigger → MultiPush (Post: Create, When: Next Free
  Slot, Text: `{{ $json.title }} {{ $json.link }}`, Accounts: your Threads and Bluesky).
- **Spreadsheet calendar:** Google Sheets Trigger (new row) → MultiPush (Post: Create, When:
  At a Time, Time: the row's date, Media URLs: the row's image link).
- **Leads to Slack:** MultiPush Trigger (New Inbox Item) → Slack (post the author, their text
  and the drafted reply) → wait for an approval → MultiPush (Inbox Item: Reply).
- **Failed post alert:** MultiPush Trigger (Post Failed) → Gmail or Telegram with
  `{{ $json.network }}: {{ $json.error }}`.
- **Sign-in reminder:** MultiPush Trigger (Account Needs Sign-In) → email yourself to sign
  the account in again in MultiPush.

API reference: https://multi-push.com/api

## Install

In n8n: Settings → Community Nodes → Install → `n8n-nodes-multipush`.

The trigger needs n8n at a public https address: MultiPush sends webhooks only to public https
URLs. A self-hosted n8n on localhost or a private network can use the MultiPush node, but not
the trigger.

## Develop

```bash
npm install --ignore-scripts   # n8n-workflow's native extras are not needed to build or test
npm test                       # builds, then runs test/*.test.mjs
npm run lint
```

## Publish

Releases go out from GitHub Actions with npm provenance (n8n accepts only those):

1. Bump `version` in package.json and push.
2. Create a GitHub Release with the tag `v<version>`; `.github/workflows/publish.yml` tests,
   lints and publishes it. The package's Trusted Publisher on npmjs.com is this repository
   and `publish.yml`.
3. Check it: `npm_config_ignore_scripts=true npx -y @n8n/scan-community-package n8n-nodes-multipush`.
4. Submit it for verification in the n8n Creator Portal, so it shows up on n8n Cloud.
