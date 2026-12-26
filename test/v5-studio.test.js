const assert = require('node:assert/strict');
const test = require('node:test');
const { v5 } = require('..');

test('studio content preserves a removed cover, explicit false and omitted fields', async () => {
  const calls = [];
  const config = new v5.Configuration({
    basePath: 'http://127.0.0.1:18090/v5',
    baseOptions: {
      adapter: async req => {
        calls.push([req.method, req.url, JSON.parse(req.data)]);
        return { status: calls.length === 1 ? 201 : 200, data: {} };
      },
    },
  });
  const api = new v5.StudioContentApi(config);
  const create = {
    project_id: 1, post_at: '2030-01-18T12:30:15+03:00', variants: [{
      account_ids: [12], format: 'short_video', media: [{ file_id: 23, cover_file_id: null }],
      instagram: { share_to_feed: false }, ai_generated: false,
    }],
  };
  const move = { publication_id: 33, post_at: '2030-01-19T12:30:15+03:00' };
  const change = { publication_id: 33, internal_name: null };
  await api.studioContentCreate({ studioPublicationCreate: create });
  await api.studioContentUpdate({ studioPublicationPatch: move });
  await api.studioContentUpdate({ studioPublicationPatch: change });
  assert.deepEqual(calls, [
    ['post', config.basePath + '/studio.content.create', create],
    ['post', config.basePath + '/studio.content.update', move],
    ['post', config.basePath + '/studio.content.update', change],
  ]);
});

test('studio media creates a separate video with a saved cover', async () => {
  const basePath = 'http://127.0.0.1:18090/v5';
  const input = { project_id: 7, source_file_id: 41, cover_file_id: 42 };
  const created = { file_id: 43, ...input };
  const config = new v5.Configuration({
    basePath,
    baseOptions: {
      adapter: async req => {
        assert.equal(req.method, 'post');
        assert.equal(req.url, basePath + '/studio.media.create');
        assert.equal(req.headers['Idempotency-Key'], 'video-cover-41-42');
        assert.deepEqual(JSON.parse(req.data), input);
        return { status: 201, data: created };
      },
    },
  });
  const response = await new v5.StudioMediaApi(config).studioMediaCreate({
    studioMediaCreate: input, idempotencyKey: 'video-cover-41-42',
  });
  assert.equal(response.status, 201);
  assert.deepEqual(response.data, created);
});
