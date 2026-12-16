const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../htdocs/assets/js/app.js'), 'utf8');
const start = source.indexOf('async function applyDocumentMetadata(');
const end = source.indexOf('function fileMetadataScanPanel(', start);
assert.ok(start >= 0 && end > start);
const implementation = source.slice(start, end);

function setup(suggest) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { value: '', textContent: '', dataset: {}, disabled: false });
    return elements.get(id);
  };
  const state = { workspace: { workspace_id: 7 } };
  const context = vm.createContext({
    document: { getElementById: element, body: { contains: () => true } },
    state, MetadataAPI: { suggest }, TextEncoder
  });
  vm.runInContext(implementation, context);
  return { apply: context.applyDocumentMetadata, element, state };
}

test('fills suggestions, preserves manual edits, and updates earlier AI suggestions', async () => {
  let response = { case_name: 'A v B', court_name: 'High Court', document_type: 'Claim' };
  const app = setup(async (workspace, text) => {
    assert.equal(workspace, 7);
    assert.equal(text, 'recognized text');
    return { metadata: response };
  });
  app.element('af-court-name').value = 'Manual court';
  await app.apply(' recognized text ');
  assert.equal(app.element('af-case-name').value, 'A v B');
  assert.equal(app.element('af-court-name').value, 'Manual court');
  assert.equal(app.element('af-name').value, 'A_v_B_Claim');
  response = { case_name: 'Corrected case', document_type: 'Claim' };
  await app.apply('recognized text');
  assert.equal(app.element('af-case-name').value, 'Corrected case');
  app.element('af-case-name').value = 'User edit';
  await app.apply('recognized text');
  assert.equal(app.element('af-case-name').value, 'User edit');
});

test('does not apply results after switching workspaces', async () => {
  let finish;
  const app = setup(() => new Promise(resolve => { finish = resolve; }));
  const pending = app.apply('text');
  app.state.workspace.workspace_id = 8;
  finish({ metadata: { case_name: 'Wrong workspace' } });
  await pending;
  assert.equal(app.element('af-case-name').value, '');
});

test('shows provider failure and allows retry', async () => {
  const app = setup(async () => { throw new Error('Provider unavailable'); });
  await app.apply('text');
  assert.match(app.element('af-ocr-status').textContent, /Provider unavailable/);
  assert.equal(app.element('af-apply-ocr').disabled, false);
});
