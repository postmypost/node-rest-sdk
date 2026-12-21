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
  await api.createProject(body);
  assert.deepEqual(requests.shift(), { method: 'post', url: basePath + '/projects', body });

  for (const patch of [
    { color: 0 },
    { avatar_file_id: null },
    { settings: { publication_time: '12:30:00' } },
    { settings: { hashtag_min: 0, hashtag_max: 3 }, previous_index: 1, current_index: 0 },
    { settings: { hashtag_min: null, hashtag_max: null } },
  ]) {
    await api.updateProject(1, patch);
    assert.deepEqual(requests.shift(), { method: 'patch', url: basePath + '/projects/1', body: patch });
  }
});

test('project and member cursors are sent without filters or limits', async () => {
  const { api, requests } = client();
  await api.getProjects('name:asc,id:desc', undefined, undefined, undefined, 10);
  await api.getProjectMembers(12, 10);
  await api.getProjectMembers(12, undefined, 'next.cursor');
  await api.getProjectMembers(12, undefined, undefined, 'prev.cursor');
  await api.getProjects(undefined, undefined, undefined, undefined, undefined, 'next.cursor');
  await api.getProjects(undefined, undefined, undefined, undefined, undefined, undefined, 'prev.cursor');
  await api.removeProjectMember(12, 2);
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
  await api.createProjectInvitation(12, {
    email, rule_names: new Set(['postProjectPublicationIndex']),
  });
  assert.deepEqual(requests.shift(), {
    method: 'post', url, body: { email, rule_names: ['postProjectPublicationIndex'] },
  });
  await api.getProjectInvitations(12, 10);
  await api.getProjectInvitations(12, undefined, 'next.cursor');
  await api.cancelProjectInvitation(12, 23);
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
  await api.getProjectAccessRules(12, undefined, { adapter });
  const { data: choices } = await api.getProjectAccessRules(12, 'ru', { adapter });
  assert.deepEqual(languages, [undefined, 'ru']);
  const selected = choices.data.find(rule => rule.name === v5.ProjectRuleName.PostProjectPublicationIndex);
  assert.equal(selected.title, 'Просмотр публикаций');
  assert.equal(selected.parent_name, v5.ProjectRuleName.PostProjectPublicationModeration);

  const email = 'colleague@example.test';
  await api.createProjectInvitation(12, { email, rule_names: new Set([selected.name]) });
  assert.deepEqual(requests[0].body, { email, rule_names: ['postProjectPublicationIndex'] });
});
