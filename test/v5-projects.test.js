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
    return { status: method === 'post' ? 201 : 200, data: {} };
  };
  const api = new v5.ProjectsApi(new v5.Configuration({
    basePath,
    accessToken: 'local-test',
    baseOptions: { adapter },
  }));
  return { api, requests };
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
  await api.removeProjectMember({ id: 12, userId: 2 });
  assert.deepEqual(requests.map(r => [r.method, r.url]), [
    ['get', basePath + '/projects?sort=name:asc,id:desc&limit=10'],
    ['get', basePath + '/projects/12/members?limit=10'],
    ['get', basePath + '/projects/12/members?before=next.cursor'],
    ['get', basePath + '/projects/12/members?after=prev.cursor'],
    ['get', basePath + '/projects?before=next.cursor'],
    ['get', basePath + '/projects?after=prev.cursor'],
    ['delete', basePath + '/projects/12/members/2'],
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
    assert.equal(request.url, basePath + '/projects/12/access-rules');
    languages.push(request.headers.get('Accept-Language'));
    return { status: 200, data: { data: rules } };
  };
  const { api, requests } = client();
  await api.getProjectAccessRules({ id: 12 }, { adapter });
  const { data: choices } = await api.getProjectAccessRules({ id: 12, acceptLanguage: 'ru' }, { adapter });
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
  const api = new v5.TimezonesApi(new v5.Configuration({ basePath, baseOptions: { adapter } }));
  const first = await api.getTimezones({ name: 'Asia', limit: 1 });
  assert.equal(first.data.data[0].utc_offset, 5.75);
  assert.equal(first.headers['x-request-id'], 'req-1');
  await api.getTimezones({ before: first.data.pagination.next });
  assert.deepEqual(requests, [basePath + '/timezones?name=Asia&limit=1', basePath + '/timezones?before=next.cursor']);
});
