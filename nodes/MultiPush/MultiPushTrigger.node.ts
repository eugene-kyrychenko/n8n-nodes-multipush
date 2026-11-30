import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { multiPushRequest } from './api';

const FRESH_SECONDS = 300; // MultiPush stamps every try anew; an older one is a replay

/** "sha256=" + HMAC-SHA256(secret, timestamp + "." + raw body), as MultiPush signs a delivery. */
function signedBy(secret: string, timestamp: string, raw: Buffer, signature: string): boolean {
	const want = Buffer.from(
		'sha256=' + createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex'),
	);
	const got = Buffer.from(signature);
	return got.length === want.length && timingSafeEqual(got, want);
}

export class MultiPushTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MultiPush Trigger',
		name: 'multiPushTrigger',
		icon: { light: 'file:multipush.svg', dark: 'file:multipush.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Starts the workflow when a post goes out or fails, an account needs to sign in, or a reply draft waits in the Inbox',
		defaults: { name: 'MultiPush Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'multiPushApi', required: true }],
		webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				required: true,
				default: 'post.published',
				options: [
					{ name: 'Account Needs Sign-In', value: 'account.signin_needed', description: 'A connected account must sign in again before it can post' },
					{ name: 'New Inbox Item', value: 'inbox.new', description: 'A reply draft to someone\'s post waits in your Inbox' },
					{ name: 'Post Failed', value: 'post.failed', description: 'A post failed after its tries' },
					{ name: 'Post Published', value: 'post.published', description: 'A post went out on one of your networks' },
				],
			},
			{
				displayName: 'n8n must be reachable at a public https address: MultiPush sends events only there.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				const url = this.getNodeWebhookUrl('default');
				const got = await multiPushRequest.call(this, 'GET', '/webhooks');
				const hooks = ((got ?? {}).webhooks ?? []) as IDataObject[];
				const event = this.getNodeParameter('event') as string;
				// a paused hook (n8n was offline too long) or one for another event: subscribe again
				return Boolean(data.secret) && hooks.some((h) => h.id === data.webhookId && h.url === url
					&& !h.paused && ((h.events ?? []) as string[]).includes(event));
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const got = (await multiPushRequest.call(this, 'POST', '/webhooks', {
					url: this.getNodeWebhookUrl('default') as string,
					events: [this.getNodeParameter('event') as string],
				})) as IDataObject;
				const data = this.getWorkflowStaticData('node');
				data.webhookId = got.id;
				data.secret = got.secret;
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (data.webhookId !== undefined) {
					// a hook the user already removed in MultiPush is gone: that is done
					await multiPushRequest.call(this, 'DELETE', `/webhooks/${data.webhookId}`, undefined, true);
				}
				delete data.webhookId;
				delete data.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const secret = this.getWorkflowStaticData('node').secret as string | undefined;
		const timestamp = req.headers['x-multipush-timestamp'] as string | undefined;
		const signature = req.headers['x-multipush-signature'] as string | undefined;
		const age = Math.abs(Date.now() / 1000 - Number(timestamp));
		if (!secret || !timestamp || !signature || !req.rawBody || !(age <= FRESH_SECONDS)
			|| !signedBy(secret, timestamp, req.rawBody, signature)) {
			this.getResponseObject().status(401).send('Bad signature');
			return { noWebhookResponse: true };
		}
		const body = req.body as IDataObject;
		if (body.event !== this.getNodeParameter('event')) return {}; // "test" from Settings
		return { workflowData: [this.helpers.returnJsonArray(body.data as IDataObject)] };
	}
}
