const assert = require('node:assert/strict');
const test = require('node:test');
const { ProjectsApi, v5 } = require('..');

test('v5 client uses the configured host and token for project operations', async () => {
  assert.notEqual(v5.ProjectsApi, ProjectsApi);
  const basePath = 'http://127.0.0.1:18090/v5';
  const requests = [];
  const api = new v5.ProjectsApi(new v5.Configuration({
    basePath,
    accessToken: 'local-test',
    baseOptions: { adapter: async request => {
      requests.push(request);
      return { status: request.method === 'post' ? 201 : 200, data: {} };
    } },
  }));

  const body = { name: 'Preview', timezone_id: 528 };
  await api.createProject(body);
  await api.getProjects('name:asc,id:desc', undefined, undefined, undefined, 10);
  await api.updateProject(1, { color: 0 });
  await api.updateProject(1, { avatar_file_id: null });
  const settings = {
    publication_time: '12:30:00', substitute_hashtag_publication: 0, substitute_hashtag_comment: 0,
    hashtag_random: 0, substitute_location_rule: 0, hashtag_min: null, hashtag_max: null,
  };
  await api.updateProjectSettings(1, settings);
  await api.getProjectMembers(12, 10);
  await api.getProjectMembers(12, undefined, 'next.cursor');
  await api.getProjectMembers(12, undefined, undefined, 'prev.cursor');
  await api.getProjects(undefined, undefined, undefined, undefined, undefined, 'next.cursor');
  await api.getProjects(undefined, undefined, undefined, undefined, undefined, undefined, 'prev.cursor');
  await api.removeProjectMember(12, 2);
  const deletion = requests.pop();
  assert.equal(deletion.method, 'delete');
  assert.equal(deletion.url, basePath + '/projects/12/members/2');
  const [create, list, edit, clear, save, ...pages] = requests;
  assert.equal(create.method, 'post');
  assert.equal(create.url, basePath + '/projects');
  assert.deepEqual(JSON.parse(create.data), body);
  assert.equal(list.method, 'get');
  assert.equal(decodeURIComponent(list.url), basePath + '/projects?sort=name:asc,id:desc&limit=10');
  assert.deepEqual(pages.map(r => decodeURIComponent(r.url).slice(basePath.length)), [
    '/projects/12/members?limit=10',
    '/projects/12/members?before=next.cursor',
    '/projects/12/members?after=prev.cursor',
    '/projects?before=next.cursor',
    '/projects?after=prev.cursor',
  ]);
  assert.equal(edit.method, 'patch');
  assert.equal(edit.url, basePath + '/projects/1');
  assert.deepEqual(JSON.parse(edit.data), { color: 0 });
  assert.deepEqual(JSON.parse(clear.data), { avatar_file_id: null });
  assert.equal(save.url, basePath + '/projects/1/settings');
  assert.deepEqual(JSON.parse(save.data), settings);
  for (const request of requests) assert.equal(request.headers.Authorization, 'Bearer local-test');
});
