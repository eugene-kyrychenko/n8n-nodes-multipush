import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodeProperties,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	NodeApiError,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { multiPushRequest, NETWORKS } from './api';

const show = (resource: string, operations: string[]) => ({
	displayOptions: { show: { resource: [resource], operation: operations } },
});

const cut = (text: unknown) => String(text ?? '').slice(0, 60);
const network = (n: unknown) => NETWORKS[n as string] ?? String(n);

/** The 10 fields people use most, for "Simplify". */
const SIMPLE = ['id', 'account_id', 'network', 'status', 'text', 'at', 'permalink', 'error', 'tag', 'first_comment'];
const simplified = (post: IDataObject) =>
	Object.fromEntries(SIMPLE.filter((k) => k in post).map((k) => [k, post[k]])) as IDataObject;

/** A "From List" / "ID" picker for one item (n8n's Resource Locator). */
const picker = (displayName: string, name: string, searchListMethod: string, operations: string[], resource: string): INodeProperties => ({
	displayName,
	name,
	type: 'resourceLocator',
	required: true,
	default: { mode: 'list', value: '' },
	modes: [
		{ displayName: 'From List', name: 'list', type: 'list', typeOptions: { searchListMethod, searchable: true } },
		{
			displayName: 'ID', name: 'id', type: 'string', placeholder: 'e.g. 101',
			validation: [{ type: 'regex', properties: { regex: '^[0-9]+$', errorMessage: 'Enter a number, e.g. 101' } }],
		},
	],
	...show(resource, operations),
});

const simplify = (resource: string, operations: string[]): INodeProperties => ({
	displayName: 'Simplify',
	name: 'simplify',
	type: 'boolean',
	default: true,
	description: 'Whether to return a simplified version of the response instead of the raw data',
	...show(resource, operations),
});

async function search(this: ILoadOptionsFunctions, path: string, key: string,
	label: (item: IDataObject) => string, filter?: string): Promise<INodeListSearchResult> {
	const got = (await multiPushRequest.call(this, 'GET', path)) ?? {};
	const results = ((got[key] ?? []) as IDataObject[])
		.map((item) => ({ name: label(item), value: String(item.id) }))
		.filter((r) => !filter || r.name.toLowerCase().includes(filter.toLowerCase()));
	return { results };
}

async function options(this: ILoadOptionsFunctions, path: string, key: string,
	label: (item: IDataObject) => string): Promise<INodePropertyOptions[]> {
	return (await search.call(this, path, key, label)).results.map((r) => ({ name: r.name, value: r.value }));
}

export class MultiPush implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MultiPush',
		name: 'multiPush',
		icon: { light: 'file:multipush.svg', dark: 'file:multipush.svg' },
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
					{ name: 'Create', value: 'create', action: 'Create post', description: 'Schedule a post, save it as a draft or publish it now' },
					{ name: 'Delete', value: 'delete', action: 'Delete post', description: 'Delete a scheduled, failed or draft post' },
					{ name: 'Get', value: 'get', action: 'Get post', description: 'Retrieve a post' },
					{ name: 'Get Many', value: 'getAll', action: 'Get many posts', description: 'Retrieve a list of posts' },
					{ name: 'Update', value: 'update', action: 'Update post', description: 'Change the text, time or tag of a scheduled post or a draft' },
				],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['inbox'] } },
				default: 'reply',
				options: [{ name: 'Reply', value: 'reply', action: 'Reply to inbox item', description: 'Publish the reply drafted for an Inbox item, as it is or with new text' }],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['draft'] } },
				default: 'approve',
				options: [{ name: 'Approve', value: 'approve', action: 'Approve draft', description: 'Approve a draft so it takes the next free slot in your schedule' }],
			},
			{
				displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				default: 'getAll',
				options: [{ name: 'Get Many', value: 'getAll', action: 'Get many accounts', description: 'Retrieve a list of your connected accounts' }],
			},

			// Post: Create
			{
				displayName: 'Account Names or IDs', name: 'accountIds', type: 'multiOptions', required: true, default: [],
				typeOptions: { loadOptionsMethod: 'getAccounts' },
				description: 'The accounts to post to. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				...show('post', ['create']),
			},
			{
				displayName: 'Text', name: 'text', type: 'string', required: true, default: '',
				placeholder: 'e.g. Our new feature is live', typeOptions: { rows: 4 }, ...show('post', ['create']),
			},
			{
				displayName: 'When', name: 'when', type: 'options', default: 'next_free', ...show('post', ['create']),
				options: [
					{ name: 'At a Time', value: 'at', description: 'At the time you set below' },
					{ name: 'Next Free Slot', value: 'next_free', description: 'The next free slot in your MultiPush schedule' },
					{ name: 'Publish Now', value: 'now', description: "Right away. The API key needs the 'publish_now' scope." },
					{ name: 'Save as Draft', value: 'draft', description: 'Kept in Drafts until you approve it' },
				],
			},
			{
				displayName: 'Time', name: 'at', type: 'dateTime', required: true, default: '',
				description: 'At least a few minutes ahead',
				displayOptions: { show: { resource: ['post'], operation: ['create'], when: ['at'] } },
			},
			{
				displayName: 'Additional Fields', name: 'additionalFields', type: 'collection', placeholder: 'Add Field',
				default: {}, ...show('post', ['create']),
				options: [
					{
						displayName: 'First Comment', name: 'firstComment', type: 'string', default: '',
						placeholder: 'e.g. Read more: https://example.com', description: 'Posted as a comment right after the post',
					},
					{
						displayName: 'Media URLs', name: 'mediaUrls', type: 'string', default: [],
						typeOptions: { multipleValues: true }, placeholder: 'e.g. https://example.com/image.png',
						description: 'Up to 4 public https links to .jpg, .png, .mp4 or .mov files',
					},
					{ displayName: 'Tag', name: 'tag', type: 'string', default: '', placeholder: 'e.g. Launch' },
				],
			},

			// Post: Get, Update, Delete
			picker('Post', 'postId', 'searchPosts', ['get', 'update', 'delete'], 'post'),
			{
				displayName: 'Update Fields', name: 'updateFields', type: 'collection', placeholder: 'Add Field',
				default: {}, ...show('post', ['update']),
				options: [
					{ displayName: 'First Comment', name: 'firstComment', type: 'string', default: '' },
					{ displayName: 'Tag', name: 'tag', type: 'string', default: '' },
					{ displayName: 'Text', name: 'text', type: 'string', default: '', typeOptions: { rows: 4 } },
					{ displayName: 'Time', name: 'at', type: 'dateTime', default: '', description: 'A new time for a scheduled post' },
				],
			},

			// Post: Get Many
			{
				displayName: 'Limit', name: 'limit', type: 'number', default: 50,
				typeOptions: { minValue: 1, maxValue: 200 }, description: 'Max number of results to return',
				...show('post', ['getAll']),
			},
			{
				displayName: 'Filters', name: 'filters', type: 'collection', placeholder: 'Add Filter',
				default: {}, ...show('post', ['getAll']),
				options: [
					{
						displayName: 'Status', name: 'status', type: 'options', default: 'scheduled',
						options: [
							{ name: 'Draft', value: 'draft' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Published', value: 'published' },
							{ name: 'Scheduled', value: 'scheduled' },
						],
					},
				],
			},
			simplify('post', ['create', 'get', 'getAll', 'update']),

			// Inbox: Reply
			picker('Inbox Item', 'itemId', 'searchInbox', ['reply'], 'inbox'),
			{
				displayName: 'Text', name: 'text', type: 'string', default: '', typeOptions: { rows: 3 },
				placeholder: 'e.g. Thanks! MultiPush does exactly that.',
				description: 'Leave empty to send the drafted reply as it is', ...show('inbox', ['reply']),
			},
			{
				displayName: 'Reply Template Name or ID', name: 'templateId', type: 'options', default: '',
				typeOptions: { loadOptionsMethod: 'getTemplates' },
				description: "Used instead of 'Text'. Choose from the list, or specify an ID using an <a href=\"https://docs.n8n.io/code/expressions/\">expression</a>.",
				...show('inbox', ['reply']),
			},

			// Draft: Approve
			picker('Draft', 'draftId', 'searchDrafts', ['approve'], 'draft'),
			{
				displayName: 'New Text', name: 'text', type: 'string', default: '', typeOptions: { rows: 3 },
				description: "Leave empty to keep the draft's text", ...show('draft', ['approve']),
			},
			simplify('draft', ['approve']),
		],
	};

	methods = {
		loadOptions: {
			async getAccounts(this: ILoadOptionsFunctions) {
				return options.call(this, '/accounts', 'accounts', (a) => `${network(a.network)} - ${a.username}`);
			},
			async getTemplates(this: ILoadOptionsFunctions) {
				return options.call(this, '/inbox', 'templates', (t) => String(t.name));
			},
		},
		listSearch: {
			async searchPosts(this: ILoadOptionsFunctions, filter?: string) {
				return search.call(this, '/posts?limit=200', 'posts',
					(p) => `${network(p.network)} (${p.status}): ${cut(p.text)}`, filter);
			},
			async searchInbox(this: ILoadOptionsFunctions, filter?: string) {
				return search.call(this, '/inbox', 'inbox', (r) => `@${r.author}: ${cut(r.text)}`, filter);
			},
			async searchDrafts(this: ILoadOptionsFunctions, filter?: string) {
				return search.call(this, '/drafts', 'drafts', (p) => `${network(p.network)}: ${cut(p.text)}`, filter);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const out: INodeExecutionData[] = [];
		const items = this.getInputData();
		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			const id = (name: string) => this.getNodeParameter(name, i, '', { extractValue: true }) as string;
			const posts = (list: IDataObject[]) =>
				(this.getNodeParameter('simplify', i, true) as boolean ? list.map(simplified) : list);
			let results: IDataObject[];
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
					const got = (await multiPushRequest.call(this, 'POST', '/posts', body)) ?? {};
					results = posts((got.posts ?? []) as IDataObject[]);
				} else if (resource === 'post' && operation === 'get') {
					const got = (await multiPushRequest.call(this, 'GET', `/posts/${id('postId')}`)) ?? {};
					results = posts([got.post as IDataObject]);
				} else if (resource === 'post' && operation === 'getAll') {
					const qs = new URLSearchParams();
					const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
					if (filters.status) qs.set('status', filters.status as string);
					qs.set('limit', String(this.getNodeParameter('limit', i, 50)));
					const got = (await multiPushRequest.call(this, 'GET', `/posts?${qs}`)) ?? {};
					results = posts((got.posts ?? []) as IDataObject[]);
				} else if (resource === 'post' && operation === 'update') {
					const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
					const body: IDataObject = {};
					if (fields.text) body.text = fields.text;
					if (fields.at) body.at = fields.at;
					if (fields.tag) body.tag = fields.tag;
					if (fields.firstComment) body.first_comment = fields.firstComment;
					const got = (await multiPushRequest.call(this, 'PATCH', `/posts/${id('postId')}`, body)) ?? {};
					results = posts([got.post as IDataObject]);
				} else if (resource === 'post') {
					await multiPushRequest.call(this, 'DELETE', `/posts/${id('postId')}`);
					results = [{ deleted: true }];
				} else if (resource === 'inbox') {
					const template = this.getNodeParameter('templateId', i, '') as string | number;
					const text = this.getNodeParameter('text', i, '') as string;
					const body: IDataObject = template ? { template: Number(template) } : text ? { text } : {};
					results = [(await multiPushRequest.call(this, 'POST', `/inbox/${id('itemId')}/reply`, body)) ?? {}];
				} else if (resource === 'draft') {
					const text = this.getNodeParameter('text', i, '') as string;
					const got = (await multiPushRequest.call(this, 'POST', `/drafts/${id('draftId')}/approve`, text ? { text } : {})) ?? {};
					results = [{ ...posts([got.post as IDataObject])[0], message: got.message }];
				} else {
					const got = (await multiPushRequest.call(this, 'GET', '/accounts')) ?? {};
					results = (got.accounts ?? []) as IDataObject[];
				}
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: i });
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, {
					itemIndex: i,
					description: (error as NodeApiError).description ?? undefined,
				});
			}
			out.push(...results.map((json) => ({ json, pairedItem: i })));
		}
		return [out];
	}
}
