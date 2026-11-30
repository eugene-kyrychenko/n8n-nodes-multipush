import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { multiPushRequest, NETWORKS } from './api';

const show = (resource: string, operation: string) => ({
	displayOptions: { show: { resource: [resource], operation: [operation] } },
});

async function list(this: ILoadOptionsFunctions, path: string, key: string,
	label: (item: IDataObject) => string): Promise<INodePropertyOptions[]> {
	const got = (await multiPushRequest.call(this, 'GET', path)) ?? {};
	return ((got[key] ?? []) as IDataObject[]).map((item) => ({
		name: label(item),
		value: item.id as number,
	}));
}

const cut = (text: unknown) => String(text ?? '').slice(0, 60);

export class MultiPush implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MultiPush',
		name: 'multiPush',
		icon: 'file:multipush.svg',
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Schedule posts to Facebook, Instagram, X, Threads, LinkedIn and Bluesky, and answer people from your Inbox',
		defaults: { name: 'MultiPush' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'multiPushApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				default: 'post',
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Draft', value: 'draft' },
					{ name: 'Inbox Item', value: 'inbox' },
					{ name: 'Post', value: 'post' },
				],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['post'] } },
				default: 'create',
				options: [
					{ name: 'Create', value: 'create', action: 'Create a post', description: 'Schedule a post, save a draft or publish now' },
					{ name: 'Get', value: 'get', action: 'Get a post', description: 'Get a post by its ID' },
				],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['inbox'] } },
				default: 'reply',
				options: [{ name: 'Reply', value: 'reply', action: 'Reply to an inbox item', description: 'Post a reply draft publicly' }],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['draft'] } },
				default: 'approve',
				options: [{ name: 'Approve', value: 'approve', action: 'Approve a draft', description: 'The draft takes the next free slot' }],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				default: 'getAll',
				options: [{ name: 'Get Many', value: 'getAll', action: 'Get many accounts', description: 'List your connected accounts' }],
			},

			// Post: Create
			{
				displayName: 'Account Names or IDs', name: 'accountIds', type: 'multiOptions', required: true, default: [],
				typeOptions: { loadOptionsMethod: 'getAccounts' },
				description: 'The accounts to post to. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				...show('post', 'create'),
			},
			{
				displayName: 'Text', name: 'text', type: 'string', required: true, default: '',
				typeOptions: { rows: 4 }, ...show('post', 'create'),
			},
			{
				displayName: 'When', name: 'when', type: 'options', default: 'next_free', ...show('post', 'create'),
				options: [
					{ name: 'At a Time', value: 'at' },
					{ name: 'Next Free Slot', value: 'next_free', description: 'The next free slot in your schedule' },
					{ name: 'Publish Now', value: 'now', description: 'Needs the publish_now scope' },
					{ name: 'Save as Draft', value: 'draft' },
				],
			},
			{
				displayName: 'Time', name: 'at', type: 'dateTime', required: true, default: '',
				description: 'At least a few minutes ahead',
				displayOptions: { show: { resource: ['post'], operation: ['create'], when: ['at'] } },
			},
			{
				displayName: 'Additional Fields', name: 'additionalFields', type: 'collection', placeholder: 'Add Field',
				default: {}, ...show('post', 'create'),
				options: [
					{ displayName: 'First Comment', name: 'firstComment', type: 'string', default: '', description: 'Posted as a comment right after the post' },
					{
						displayName: 'Media URLs', name: 'mediaUrls', type: 'string', default: [],
						typeOptions: { multipleValues: true },
						description: 'Up to 4 public https links to .jpg, .png, .mp4 or .mov files',
					},
					{ displayName: 'Tag', name: 'tag', type: 'string', default: '' },
				],
			},

			// Post: Get
			{ displayName: 'Post ID', name: 'postId', type: 'number', required: true, default: 0, ...show('post', 'get') },

			// Inbox: Reply
			{
				displayName: 'Inbox Item Name or ID', name: 'itemId', type: 'options', required: true, default: '',
				typeOptions: { loadOptionsMethod: 'getInbox' },
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				...show('inbox', 'reply'),
			},
			{
				displayName: 'Text', name: 'text', type: 'string', default: '', typeOptions: { rows: 3 },
				description: 'Leave empty to send the draft as it is', ...show('inbox', 'reply'),
			},
			{
				displayName: 'Reply Template Name or ID', name: 'templateId', type: 'options', default: '',
				typeOptions: { loadOptionsMethod: 'getTemplates' },
				description: 'Used instead of the text. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				...show('inbox', 'reply'),
			},

			// Draft: Approve
			{
				displayName: 'Draft Name or ID', name: 'draftId', type: 'options', required: true, default: '',
				typeOptions: { loadOptionsMethod: 'getDrafts' },
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				...show('draft', 'approve'),
			},
			{
				displayName: 'New Text', name: 'text', type: 'string', default: '', typeOptions: { rows: 3 },
				description: 'Leave empty to keep the draft\'s text', ...show('draft', 'approve'),
			},
		],
	};

	methods = {
		loadOptions: {
			async getAccounts(this: ILoadOptionsFunctions) {
				return list.call(this, '/accounts', 'accounts',
					(a) => `${NETWORKS[a.network as string] ?? a.network} - ${a.username}`);
			},
			async getInbox(this: ILoadOptionsFunctions) {
				return list.call(this, '/inbox', 'inbox', (r) => `@${r.author}: ${cut(r.text)}`);
			},
			async getTemplates(this: ILoadOptionsFunctions) {
				return list.call(this, '/inbox', 'templates', (t) => String(t.name));
			},
			async getDrafts(this: ILoadOptionsFunctions) {
				return list.call(this, '/drafts', 'drafts',
					(p) => `${NETWORKS[p.network as string] ?? p.network}: ${cut(p.text)}`);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const out: INodeExecutionData[] = [];
		const items = this.getInputData();
		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			let got: IDataObject | null;
			try {
				if (resource === 'post' && operation === 'create') {
					const when = this.getNodeParameter('when', i) as string;
					const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					const body: IDataObject = {
						text: this.getNodeParameter('text', i) as string,
						account_ids: (this.getNodeParameter('accountIds', i) as Array<string | number>).map(Number),
					};
					if (when === 'at') body.at = this.getNodeParameter('at', i) as string;
					else body[when] = true;
					const media = (extra.mediaUrls as string[] | undefined)?.filter(Boolean);
					if (media?.length) body.media_urls = media;
					if (extra.firstComment) body.first_comment = extra.firstComment;
					if (extra.tag) body.tag = extra.tag;
					got = await multiPushRequest.call(this, 'POST', '/posts', body);
				} else if (resource === 'post') {
					got = await multiPushRequest.call(this, 'GET', `/posts/${this.getNodeParameter('postId', i)}`);
				} else if (resource === 'inbox') {
					const template = this.getNodeParameter('templateId', i, '') as string | number;
					const text = this.getNodeParameter('text', i, '') as string;
					const body: IDataObject = template ? { template: Number(template) } : text ? { text } : {};
					got = await multiPushRequest.call(this, 'POST', `/inbox/${this.getNodeParameter('itemId', i)}/reply`, body);
				} else if (resource === 'draft') {
					const text = this.getNodeParameter('text', i, '') as string;
					got = await multiPushRequest.call(this, 'POST', `/drafts/${this.getNodeParameter('draftId', i)}/approve`, text ? { text } : {});
				} else {
					got = await multiPushRequest.call(this, 'GET', '/accounts');
					out.push(...this.helpers.returnJsonArray(((got ?? {}).accounts ?? []) as IDataObject[]));
					continue;
				}
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: i });
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
			out.push(...this.helpers.returnJsonArray(got ?? {}));
		}
		return [out];
	}
}
