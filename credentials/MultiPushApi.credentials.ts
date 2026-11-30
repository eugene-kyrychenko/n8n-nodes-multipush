import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class MultiPushApi implements ICredentialType {
	name = 'multiPushApi';

	displayName = 'MultiPush API';

	documentationUrl = 'https://multi-push.com/api';

	icon: Icon = { light: 'file:multipush.svg', dark: 'file:multipush.svg' };

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Make a key in MultiPush: Settings → API. Give it the read and write scopes, and reply to answer from your Inbox.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: 'https://multi-push.com/api/v1', url: '/me' },
	};
}
