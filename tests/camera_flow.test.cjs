const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../htdocs/assets/js/app.js'), 'utf8');
const part = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const implementation = part('function stopDocumentCamera()', 'function stopDocumentOcrWorker()') +
  part('async function startDocumentCamera()', 'async function applyDocumentMetadata(');

function setup(getUserMedia, load = async () => {}) {
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const video = { videoWidth: 800, videoHeight: 600, srcObject: null, play: async () => {} };
  const button = { disabled: true };
  const status = { textContent: '', dataset: {} };
  const feedback = { classList: { remove() {}, add() {} } };
  const elements = {
    'af-camera-panel': dialog, 'af-camera-video': video, 'af-camera-status': { textContent: '' },
    'af-capture-document': button, 'af-ocr-status': status, 'af-scan-feedback': feedback,
    'af-ocr-review': feedback, 'af-ocr-text': { value: '' }
  };
  const document = {
    getElementById: id => elements[id], body: { contains: () => true },
    createElement: () => ({ getContext: () => ({ drawImage() {} }) })
  };
  const context = vm.createContext({
    document, navigator: { mediaDevices: { getUserMedia } }, loadTesseractLibrary: load,
    window: { Tesseract: { createWorker: async () => ({ recognize: async () => ({ data: { text: 'Case name: Test v Test' } }) }) } },
    stopDocumentOcrWorker() { context.advanceGeneration(); }, applyDocumentMetadata: async () => {}
  });
  vm.runInContext('let documentCameraStream = null, documentCameraRequestId = 0, documentOcrGeneration = 0, documentOcrWorker = null; function advanceGeneration() { documentOcrGeneration++; }\n' + implementation, context);
  return { context, dialog, video, button, status };
}

test('snap closes camera and stops tracks before OCR finishes', async () => {
  let stopped = 0, finish;
  const app = setup(async () => ({ getTracks: () => [{ stop: () => stopped++ }] }),
    () => new Promise(resolve => { finish = resolve; }));
  await app.context.startDocumentCamera();
  assert.equal(app.dialog.open, true);
  assert.equal(app.button.disabled, false);
  const pending = app.context.captureDocumentAndSuggestMetadata();
  assert.equal(app.dialog.open, false);
  assert.equal(stopped, 1);
  assert.equal(app.video.srcObject, null);
  assert.match(app.status.textContent, /Loading/);
  finish();
  await pending;
});

test('cancel during permission request stops late stream', async () => {
  let finish, stopped = 0;
  const app = setup(() => new Promise(resolve => { finish = resolve; }));
  const pending = app.context.startDocumentCamera();
  app.context.stopDocumentCamera();
  finish({ getTracks: () => [{ stop: () => stopped++ }] });
  await pending;
  assert.equal(app.dialog.open, false);
  assert.equal(stopped, 1);
  assert.equal(app.button.disabled, true);
});

test('permission denial stays in camera view with a useful error', async () => {
  const app = setup(async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); });
  await app.context.startDocumentCamera();
  assert.equal(app.dialog.open, true);
  assert.equal(app.button.disabled, true);
});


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
    part('function openNativeDocumentCamera()', 'async function captureDocumentAndSuggestMetadata('), context);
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
  vm.runInContext(part('function openNativeDocumentCamera()', 'async function captureDocumentAndSuggestMetadata('), context);
  const input = { files: [], value: '' };
  await context.readDocumentPhoto(input);
  assert.equal(input.value, '');
});
