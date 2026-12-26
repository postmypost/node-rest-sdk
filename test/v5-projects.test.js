const assert = require('node:assert/strict');
const test = require('node:test');
const { ProjectsApi, v5 } = require('..');

const basePath = 'http://127.0.0.1:18090/v5';

function client() {
  const requests = [];
  const adapter = async request => {
    assert.equal(request.headers.Authorization, 'Bearer local-test');
    const { method, url, data } = request;
    requests.push({ method, url: decodeURIComponent(url), body: data && JSON.parse(data) });
    if (request.headers.has('If-Match')) requests.at(-1).ifMatch = request.headers.get('If-Match');
    return { status: method === 'post' ? 201 : 200, data: {} };
  };
  const config = new v5.Configuration({
    basePath,
    accessToken: 'local-test',
    baseOptions: { adapter },
  });
  return { api: new v5.ProjectsApi(config), config, requests };
}

test('create and patch preserve omitted fields, explicit nulls and zero indices', async () => {
  assert.notEqual(v5.ProjectsApi, ProjectsApi);
  const { api, requests } = client();
  const body = { name: 'Preview', timezone_id: 528 };
  await api.createProject({ createProjectRequest: body });
  assert.deepEqual(requests.shift(), { method: 'post', url: basePath + '/projects', body });

  for (const patch of [
    { color: 0 },
    { avatar_file_id: null },
    { settings: { publication_time: '12:30:00' } },
    { settings: { hashtag_min: 0, hashtag_max: 3 }, previous_index: 1, current_index: 0 },
    { settings: { hashtag_min: null, hashtag_max: null } },
  ]) {
    await api.updateProject({ id: 1, updateProjectRequest: patch });
    assert.deepEqual(requests.shift(), { method: 'patch', url: basePath + '/projects/1', body: patch });
  }
});

test('project and member cursors are sent without filters or limits', async () => {
  const { api, requests } = client();
  await api.getProjects({ sort: 'name:asc,id:desc', limit: 10 });
  await api.getProjectMembers({ id: 12, limit: 10 });
  await api.getProjectMembers({ id: 12, before: 'next.cursor' });
  await api.getProjectMembers({ id: 12, after: 'prev.cursor' });
  await api.getProjects({ before: 'next.cursor' });
  await api.getProjects({ after: 'prev.cursor' });
  await assert.rejects(api.removeProjectMember({ id: 12, memberId: 23 }), { field: 'ifMatch' });
  const ifMatch = '"' + 'a'.repeat(64) + '"';
  await api.removeProjectMember({ id: 12, memberId: 23, ifMatch });
  assert.equal(requests.at(-1).ifMatch, ifMatch);
  assert.deepEqual(requests.map(r => [r.method, r.url]), [
    ['get', basePath + '/projects?sort=name:asc,id:desc&limit=10'],
    ['get', basePath + '/projects/12/members?limit=10'],
    ['get', basePath + '/projects/12/members?before=next.cursor'],
    ['get', basePath + '/projects/12/members?after=prev.cursor'],
    ['get', basePath + '/projects?before=next.cursor'],
    ['get', basePath + '/projects?after=prev.cursor'],
    ['delete', basePath + '/projects/12/members/23'],
  ]);
});

test('create, page through and cancel invitations', async () => {
  const { api, requests } = client();
  const url = basePath + '/projects/12/invitations';
  const email = 'colleague@example.test';
  await api.createProjectInvitation({
    id: 12, createProjectInvitationRequest: { email, rule_names: new Set(['postProjectPublicationIndex']) },
  });
  assert.deepEqual(requests.shift(), {
    method: 'post', url, body: { email, rule_names: ['postProjectPublicationIndex'] },
  });
  await api.getProjectInvitations({ id: 12, limit: 10 });
  await api.getProjectInvitations({ id: 12, before: 'next.cursor' });
  await api.cancelProjectInvitation({ id: 12, invitationId: 23 });
  assert.deepEqual(requests.map(r => [r.method, r.url]), [
    ['get', url + '?limit=10'],
    ['get', url + '?before=next.cursor'],
    ['delete', url + '/23'],
  ]);
});

test('invite with the selected access rule name and no parent grant', async () => {
  const rules = [
    { name: 'postProjectPublicationModeration', group: 'general', title: 'Управление публикациями' },
    { name: 'postProjectPublicationIndex', group: 'general', title: 'Просмотр публикаций',
      parent_name: 'postProjectPublicationModeration' },
  ];
  const languages = [];
  const adapter = async request => {
    assert.equal(request.method, 'get');
    assert.equal(request.url, basePath + '/access-rules?project_id=12');
    languages.push(request.headers.get('Accept-Language'));
    return { status: 200, data: { data: rules } };
  };
  const { api, requests } = client();
  await api.getProjectAccessRules({ projectId: 12 }, { adapter });
  const { data: choices } = await api.getProjectAccessRules({ projectId: 12, acceptLanguage: 'ru' }, { adapter });
  assert.deepEqual(languages, [undefined, 'ru']);
  const selected = choices.data.find(rule => rule.name === v5.ProjectRuleName.PostProjectPublicationIndex);
  assert.equal(selected.title, 'Просмотр публикаций');
  assert.equal(selected.parent_name, v5.ProjectRuleName.PostProjectPublicationModeration);

  const email = 'colleague@example.test';
  await api.createProjectInvitation({
    id: 12, createProjectInvitationRequest: { email, rule_names: new Set([selected.name]) },
  });
  assert.deepEqual(requests[0].body, { email, rule_names: ['postProjectPublicationIndex'] });
});

test('retry a POST and use version headers for edits and reordering', async () => {
  const requests = [];
  const adapter = async request => {
    requests.push(request);
    return { status: 200, headers: { etag: '"v1"', 'x-order-version': 'a'.repeat(64) }, data: {} };
  };
  const { api } = client();
  const input = {
    createProjectRequest: { name: 'Preview', timezone_id: 528 },
    idempotencyKey: 'test-create-1', acceptLanguage: 'ru',
  };
  await api.createProject(input, { adapter });
  await api.createProject(input, { adapter });
  const detail = await api.getProject({ id: 1 }, { adapter });
  const list = await api.getProjects({ sort: 'position:asc,name:asc' }, { adapter });
  await api.updateProject({
    id: 1, ifMatch: detail.headers.etag,
    updateProjectRequest: { previous_index: 0, current_index: 1, order_version: list.headers['x-order-version'] },
  }, { adapter });
  assert.equal(requests[0].headers.get('Accept-Language'), 'ru');
  assert.equal(requests[0].headers.get('Idempotency-Key'), 'test-create-1');
  assert.equal(requests[1].headers.get('Idempotency-Key'), 'test-create-1');
  assert.equal(requests[1].data, requests[0].data);
  assert.equal(requests[4].headers.get('If-Match'), '"v1"');
  assert.deepEqual(JSON.parse(requests[4].data), {
    previous_index: 0, current_index: 1, order_version: 'a'.repeat(64),
  });
});

test('time zones keep fractional offsets and page with just the cursor', async () => {
  const requests = [];
  const adapter = async request => {
    requests.push(decodeURIComponent(request.url));
    return { status: 200, headers: { 'x-request-id': 'req-1' }, data: {
      data: [{ id: 1, name: 'Asia/Kathmandu', utc_offset: 5.75 }],
      pagination: { next: 'next.cursor', previous: null },
    } };
  };
  const api = new v5.ReferenceApi(new v5.Configuration({ basePath, baseOptions: { adapter } }));
  const first = await api.getTimezones({ name: 'Asia', limit: 1 });
  assert.equal(first.data.data[0].utc_offset, 5.75);
  assert.equal(first.headers['x-request-id'], 'req-1');
  await api.getTimezones({ before: first.data.pagination.next });
  assert.deepEqual(requests, [basePath + '/reference/timezones?name=Asia&limit=1', basePath + '/reference/timezones?before=next.cursor']);
});

test('v5 modules route project collections, single resources and cursor pages', async () => {
  const { config, requests } = client();
  const project = { projectId: 12 };
  const runId = '0123456789abcdef01234567';
  const cases = [
    [v5.AccountsApi, 'getAccounts', project, '/accounts?project_id=12'],
    [v5.AutomationApi, 'getAutomationRun', { id: runId }, '/automation/runs/' + runId],
    [v5.DiscussionApi, 'getDiscussionComments', { ...project, taskId: 7 }, '/discussion/comments?project_id=12&task_id=7'],
    [v5.DiscussionApi, 'markDiscussionRead', { id: 9 }, '/discussion/comments/9/read', 'put'],
    [v5.LocationApi, 'getLocations', project, '/location/places?project_id=12'],
    [v5.LocationApi, 'getLocationRules', project, '/location/rules?project_id=12'],
    [v5.LocationApi, 'getLocationSuggestions', { ...project, q: 'Park' }, '/location/suggestions?project_id=12&q=Park'],
    [v5.MediaApi, 'getFile', { id: 88 }, '/media/files/88'],
    [v5.ModulesApi, 'getModules', {}, '/modules/catalog'],
    [v5.ModulesApi, 'getProjectModules', project, '/modules/connections?project_id=12'],
    [v5.NotificationsApi, 'getNotificationRules', project, '/notifications/recipients?project_id=12'],
    [v5.PixtaApi, 'getPixtaDocuments', project, '/pixta/documents?project_id=12'],
    [v5.PixtaApi, 'getPixtaTemplates', { before: 'next.cursor' }, '/pixta/templates?before=next.cursor'],
    [v5.PixtaApi, 'getPixtaExport', { id: 7 }, '/pixta/exports/7'],
    [v5.PlanningApi, 'getPublicationCalendar', project, '/planning/calendar?project_id=12'],
    [v5.PublicationsApi, 'getPublicationHistory', { id: 42 }, '/publications/42/history'],
    [v5.PublicationsApi, 'getPublicationHistory', { id: 42, before: 'next.cursor' }, '/publications/42/history?before=next.cursor'],
    [v5.PublicationsApi, 'getPublicationPreview', { id: 42 }, '/publications/42/preview'],
    [v5.PublishingApi, 'getTagRules', project, '/publishing/rules/hashtags?project_id=12'],
    [v5.SettingsApi, 'getQuickAnswers', project, '/settings/quick-answers?project_id=12'],
    [v5.SocialApi, 'getMentionSuggestions', { accountId: 3, q: 'VK' }, '/social/mention-suggestions?account_id=3&q=VK'],
    [v5.TasksApi, 'getTaskSteps', { ...project, boardId: 6 }, '/tasks/columns?project_id=12&board_id=6'],
    [v5.TasksApi, 'getTasks', { ...project, boardId: 6, stepId: 8 }, '/tasks/cards?project_id=12&board_id=6&step_id=8'],
    [v5.WidgetsApi, 'getWidgets', {}, '/widgets/catalog'],
    [v5.WidgetsApi, 'getProjectWidgets', project, '/widgets/placements?project_id=12'],
  ];
  for (const [Api, operation, args, path, method = 'get'] of cases) {
    await new Api(config)[operation](args);
    assert.deepEqual(requests.shift(), { method, url: basePath + path, body: undefined }, operation);
  }
  await assert.rejects(new v5.PublicationsApi(config).getPublicationHistory({ publicationId: 42 }), { field: 'id' });
});

test('guest preview sends only the link credential in the Authorization header', async () => {
  const key = 'a_-1'.repeat(8);
  const adapter = async request => {
    assert.equal(request.url, basePath + '/publications/42/shared-preview');
    assert.equal(request.headers.get('Authorization'), 'Bearer ' + key);
    return { status: 200, data: {} };
  };
  const guest = new v5.Configuration({ basePath, accessToken: key, baseOptions: { adapter } });
  await new v5.PublicationsApi(guest).getSharedPublication({ id: 42 });
});
