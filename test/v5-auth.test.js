const assert = require('node:assert/strict');
const test = require('node:test');
const { v5 } = require('..');

const post = { account_id: 2, content_ref: 'content_example' };
const update = { publication_id: 33, internal_name: 'Museum' };
const version = '"v1"';
const accounts = v5.HubAccountsApiAxiosParamCreator;
const content = v5.HubContentApiAxiosParamCreator;
const analytics = v5.HubAnalyticsApiAxiosParamCreator;
const report = [undefined, undefined, undefined, undefined, 1, 2];
for (const [client, method, args, scope] of [
  [v5.StudioContentApiAxiosParamCreator, 'studioContentUpdate', [update, version], 'studio.content.update'],
  [accounts, 'hubAccountsMeGet', [2], 'hub.accounts.read'],
  [accounts, 'hubAccountsGet', [2, 'profile_example'], 'hub.accounts.read'],
  [accounts, 'hubAccountsSearch', [undefined, 2, 'Museum', 'community'], 'hub.accounts.read'],
  [content, 'hubContentCreate', [{ account_id: 2, format: 'post', text: 'Museum' }], 'hub.content.create'],
  [content, 'hubContentUpdate', [{ ...post, comments_enabled: false }, undefined, undefined, version], 'hub.content.update'],
  [content, 'hubContentPin', [post, undefined, undefined, version], 'hub.content.create'],
  [content, 'hubContentDelete', [post, undefined, undefined, version], 'hub.content.delete'],
  [analytics, 'hubAnalyticsMeGet', [2], 'hub.analytics.read'],
  [analytics, 'hubAnalyticsChannelsAudienceGet', [1, 2], 'hub.analytics.read'],
  [analytics, 'hubAnalyticsChannelsInsightsList', report, 'hub.analytics.read'],
  [analytics, 'hubAnalyticsContentList', [...report, new Set(['post'])], 'hub.analytics.read'],
  [analytics, 'hubAnalyticsContentGet', [...report, 'post', 'external_post'], 'hub.analytics.read'],
  [v5.HubThreadsApiAxiosParamCreator, 'hubThreadsDelete',
    [{ account_id: 2, thread_ref: 'thread_example' }, undefined, undefined, version], 'hub.threads.delete'],
  [v5.HubCommentsApiAxiosParamCreator, 'hubCommentsDelete',
    [{ ...post, comment_ref: 'comment_example' }, undefined, undefined, version], 'hub.comments.delete'],
]) {
  test(method + ' uses the scoped token exactly once', async () => {
    const calls = [];
    const config = new v5.Configuration({
      accessToken: async (...args) => {
        calls.push(args);
        return args.length ? 'scoped' : 'default';
      },
    });
    const request = await client(config)[method](...args);
    assert.deepEqual(calls, [['OAuth2', [scope]]]);
    assert.equal(request.options.headers.Authorization, 'Bearer scoped');
    if (args.includes(version)) assert.equal(request.options.headers['If-Match'], version);
  });
}

test('Bearer-only operations request a token without scopes once', async () => {
  const calls = [];
  const config = new v5.Configuration({
    accessToken: (...args) => {
      calls.push(args);
      return 'default';
    },
  });
  const request = await v5.ReferenceApiAxiosParamCreator(config).getTimezones();
  assert.deepEqual(calls, [[]]);
  assert.equal(request.options.headers.Authorization, 'Bearer default');
});

test('static access tokens work for scoped and Bearer-only operations', async () => {
  const config = new v5.Configuration({ accessToken: 'static' });
  const pin = await v5.HubContentApiAxiosParamCreator(config).hubContentPin(post);
  const zones = await v5.ReferenceApiAxiosParamCreator(config).getTimezones();
  assert.equal(pin.options.headers.Authorization, 'Bearer static');
  assert.equal(zones.options.headers.Authorization, 'Bearer static');
});
