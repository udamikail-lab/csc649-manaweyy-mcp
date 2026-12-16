const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../htdocs/assets/js/app.js'), 'utf8');
const part = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

test('native photo keeps high resolution within the canvas limit and releases its URL', async () => {
  let canvas, revoked, processed;
  const status = { textContent: '', dataset: {} };
  const elements = {
    'af-ocr-status': status,
    'af-scan-feedback': { classList: { remove() {} } },
    'af-ocr-review': { classList: { add() {} } }
  };
  class Photo {
    constructor() { this.naturalWidth = 4032; this.naturalHeight = 3024; }
    set src(value) { queueMicrotask(() => this.onload()); }
  }
  const context = vm.createContext({
    document: {
      getElementById: id => elements[id], body: { contains: () => true },
      createElement: () => (canvas = { getContext: () => ({ fillRect() {}, drawImage() {} }) })
    },
    Image: Photo,
    URL: { createObjectURL: () => 'blob:photo', revokeObjectURL: url => { revoked = url; } },
    stopDocumentOcrWorker() { context.advanceGeneration(); },
    processDocumentCanvas: async (image, prefix, job) => { processed = { image, prefix, job }; }
  });
  vm.runInContext('let documentOcrGeneration = 0; function advanceGeneration() { documentOcrGeneration++; }\n' +
    part('function openNativeDocumentCamera()', 'async function processDocumentCanvas('), context);
  const input = { files: [{}], value: 'photo.jpg' };
  await context.readDocumentPhoto(input);
  assert.equal(input.value, '');
  assert.equal(canvas.width, 3600);
  assert.equal(canvas.height, 2700);
  assert.equal(processed.prefix, 'af');
  assert.equal(revoked, 'blob:photo');
});

test('canceling the native picker leaves the form alone', async () => {
  const context = vm.createContext({});
  vm.runInContext(part('function openNativeDocumentCamera()', 'async function processDocumentCanvas('), context);
  const input = { files: [], value: '' };
  await context.readDocumentPhoto(input);
  assert.equal(input.value, '');
});
