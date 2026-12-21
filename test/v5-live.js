const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { v5 } = require('..');

const basePath = process.env.POSTMYPOST_V5_SMOKE_URL;
test('local v5 project lifecycle', { skip: !basePath }, async () => {
  assert.match(basePath, /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/v5$/);
  assert.equal(process.env.API_TOKEN === 'local-user-1', true, 'Use the local fixture token');
  const config = new v5.Configuration({
    basePath, accessToken: process.env.API_TOKEN,
    baseOptions: { proxy: false, maxRedirects: 0, timeout: 10000 },
  });
  const zones = await new v5.TimezonesApi(config).getTimezones({ id: 302 });
  assert.equal(zones.data.data[0].utc_offset, 5.75);
  assert.ok(zones.headers['x-request-id']);

  const projects = new v5.ProjectsApi(config);
  const idempotencyKey = randomUUID();
  const name = 'NodeSDK' + idempotencyKey.slice(0, 8);
  const input = { createProjectRequest: { name, timezone_id: zones.data.data[0].id }, idempotencyKey };
  const ids = new Set();
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data } = await projects.createProject(input);
      assert.equal(data.name, name);
      ids.add(data.id);
    }
    assert.equal(ids.size, 1);
    const [id] = ids;
    const list = await projects.getProjects({ id });
    assert.match(list.headers['x-order-version'], /^[a-f0-9]{64}$/i);
    assert.equal(list.data.data[0].id, id);
    assert.equal('settings' in list.data.data[0], false);

    const detail = await projects.getProject({ id });
    const ifMatch = detail.headers.etag;
    assert.match(ifMatch, /^".+"$/);
    const changed = await projects.updateProject({ id, ifMatch, updateProjectRequest: { color: 7 } });
    assert.equal(changed.data.color, 7);
    assert.notEqual(changed.headers.etag, ifMatch);
    await assert.rejects(
      projects.updateProject({ id, ifMatch, updateProjectRequest: { color: 8 } }),
      error => error.response.status === 412 && error.response.data.code === 'precondition_failed',
    );
    await assert.rejects(
      projects.updateProject({ id, acceptLanguage: 'ru', updateProjectRequest: {
        settings: { hashtag_min: 3, hashtag_max: 2 },
      } }),
      error => error.response.status === 422 && error.response.data.code === 'validation_failed'
        && error.response.data.errors[0].field === 'settings.hashtag_max',
    );
  } finally {
    for (const id of ids) await projects.deleteProject({ id });
  }
  assert.deepEqual((await projects.getProjects({ name })).data.data, []);
});
