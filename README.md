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
- **MultiPush:** Post (Create: next free slot, a time, a draft or now, with photo and video
  links; Get), Inbox Item (Reply, with text or a saved template), Draft (Approve), Account
  (Get Many). Usable as an AI agent tool.

## Credentials

An API key from Settings → API in MultiPush. Scopes: read, write; reply for the Inbox;
publish_now for "Publish now".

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
