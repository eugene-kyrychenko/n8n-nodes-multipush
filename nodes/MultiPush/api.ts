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
			message: (error.message as string) || `MultiPush answered ${response.statusCode}.`,
			httpCode: String(response.statusCode),
		});
	}
	return response.body;
}
