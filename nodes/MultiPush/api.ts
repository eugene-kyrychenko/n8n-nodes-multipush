import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const API = 'https://multi-push.com/api/v1';

export const NETWORKS: Record<string, string> = {
	facebook: 'Facebook Page',
	instagram: 'Instagram',
	x: 'X',
	threads: 'Threads',
	linkedin: 'LinkedIn',
	linkedin_page: 'LinkedIn Page',
	bluesky: 'Bluesky',
};

// What to do next, by HTTP status (the message above it says what happened).
const HOW_TO_FIX: Record<number, string> = {
	0: 'Check the values in the node and try again. If it keeps happening, write to support@multi-push.com.',
	400: 'Check the values in the node: the message above names the one MultiPush did not accept.',
	401: "Open the MultiPush credential and paste a current API key from Settings → API in MultiPush.",
	402: 'Your MultiPush plan is not active. Renew it in MultiPush under Settings → Plan; reading still works.',
	403: 'Give the API key the scope named above in Settings → API in MultiPush, or make a new key with it.',
	404: 'It may have been deleted or published already. Pick it again from the list.',
	409: 'Nothing was changed. Adjust the node as the message above says and run it again.',
	429: 'MultiPush limits how fast a key can work. Wait a minute, or the time the message names, and run it again.',
	500: 'MultiPush could not finish this. Try again in a few minutes.',
	502: 'The network did not accept it. Try again later; MultiPush shows the details on the post.',
};

/** One call to the MultiPush API -> its JSON; our {error: {message}} becomes the node's error.
 * allow404: a 404 gives null instead. */
export async function multiPushRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	allow404 = false,
): Promise<IDataObject | null> {
	const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'multiPushApi', {
		method,
		url: API + path,
		body,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as { statusCode: number; body: IDataObject };
	if (allow404 && response.statusCode === 404) return null;
	if (response.statusCode >= 400) {
		const error = ((response.body ?? {}).error ?? {}) as IDataObject;
		throw new NodeApiError(this.getNode(), (response.body ?? {}) as JsonObject, {
			message: (error.message as string) || `MultiPush answered ${response.statusCode}`,
			description: HOW_TO_FIX[response.statusCode] ?? HOW_TO_FIX[0],
			httpCode: String(response.statusCode),
		});
	}
	return response.body;
}
