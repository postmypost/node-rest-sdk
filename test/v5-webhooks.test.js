const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { v5 } = require('..');

test('TypeScript accepts arrays of event names on input and output', () => {
  const file = path.join(__dirname, 'webhook-consumer.ts');
  const example = `
    import { v5 } from '..';
    async function subscribe(api: v5.WebhooksApi) {
      const created = await api.webhooksCreate({ projectWebhookCreate: {
        project_id: 1, url: 'https://example.org/hooks', events: ['rubrics.created']
      }});
      const events: v5.ProjectWebhookEventsEnum[] = created.data.events;
      const webhook_id = created.data.id;
      await api.webhooksUpdate({ projectWebhookPatch: { webhook_id, events: [...events, 'rubrics.updated'] } });
      const current = await api.webhooksGet({ webhookId: webhook_id });
      // @ts-expect-error Internal subscription changes are not selectable events.
      current.data.events.push('webhooks.tested');
      return current.data.events[0];
    }
  `;
  const options = { noEmit: true, strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS };
  const host = ts.createCompilerHost(options);
  const read = host.readFile;
  host.readFile = name => name === file ? example : read(name);
  const program = ts.createProgram([file], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, host));
});

test('all six webhook operations preserve JSON arrays, targets and version headers', async () => {
  const basePath = 'https://api.example.test/v5';
  const input = { project_id: 1, url: 'https://example.org/hooks', events: ['rubrics.created'] };
  const saved = { id: 7, ...input, name: 'Webhook', enabled: true, public_key: null };
  const patch = { webhook_id: 7, events: ['rubrics.updated'], enabled: false };
  const target = { webhook_id: 7 };
  const ifMatch = '"' + 'a'.repeat(64) + '"';
  const steps = [
    ['post', 'create', input, 201, saved],
    ['get', 'get?webhook_id=7', undefined, 200, saved],
    ['get', 'list?project_id=1', undefined, 200, { data: [saved], pagination: { next: null, previous: null } }],
    ['post', 'update', patch, 200, { ...saved, events: patch.events, enabled: false }],
    ['post', 'test', target, 200, { delivered: true, http_status: 204 }],
    ['post', 'delete', target, 204, undefined],
  ];
  const adapter = async request => {
    const [method, operation, body, status, response] = steps.shift();
    assert.equal(request.method, method);
    assert.equal(request.url, basePath + '/webhooks.' + operation);
    assert.equal(request.headers.get('Authorization'), 'Bearer local-test');
    assert.equal(request.headers.get('Idempotency-Key'), body ? 'key-' + operation : undefined);
    assert.equal(request.headers.get('If-Match'), body?.webhook_id ? ifMatch : undefined);
    assert.deepEqual(request.data && JSON.parse(request.data), body);
    return { status, data: response && JSON.stringify(response) };
  };
  const api = new v5.WebhooksApi(new v5.Configuration({ basePath, accessToken: 'local-test', baseOptions: { adapter } }));
  const created = await api.webhooksCreate({ projectWebhookCreate: input, idempotencyKey: 'key-create' });
  assert.deepEqual(created.data.events, ['rubrics.created']);
  const current = await api.webhooksGet({ webhookId: 7 });
  assert.ok(Array.isArray(current.data.events));
  const list = await api.webhooksList({ projectId: 1 });
  assert.deepEqual(list.data.data, [saved]);
  const updated = await api.webhooksUpdate({ projectWebhookPatch: patch, ifMatch, idempotencyKey: 'key-update' });
  assert.deepEqual(updated.data.events, ['rubrics.updated']);
  const checked = await api.webhooksTest({ projectWebhookTarget: target, ifMatch, idempotencyKey: 'key-test' });
  assert.deepEqual(checked.data, { delivered: true, http_status: 204 });
  const deleted = await api.webhooksDelete({ projectWebhookTarget: target, ifMatch, idempotencyKey: 'key-delete' });
  assert.equal(deleted.status, 204);
  assert.equal(steps.length, 0);
});
