import test from 'node:test';
import assert from 'node:assert/strict';
import { parseToml, parseArgs, parseVoice } from '../lib/config.mjs';
import { normaliseScript } from '../lib/script.mjs';
import { resolveTts } from '../lib/tts.mjs';
import { toSrt, srtTime } from '../lib/srt.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('parseToml reads strings, bare words, comments', () => {
  const c = parseToml('# x\nengine = "openai"\nvoice = "coral" # trailing\nlanguage = da\ninstructions = "Tal \\"roligt\\" på dansk"\n');
  assert.deepEqual(c, { engine: 'openai', voice: 'coral', language: 'da', instructions: 'Tal "roligt" på dansk' });
});

test('parseArgs and parseVoice', () => {
  const { script, opts } = parseArgs(['s.json', 'voice=openai:nova', 'pr=12', 'lang=da']);
  assert.equal(script, 's.json');
  assert.deepEqual(opts, { voice: 'openai:nova', pr: '12', lang: 'da' });
  assert.deepEqual(parseVoice('macos:Sara'), { engine: 'macos', voice: 'Sara' });
  assert.deepEqual(parseVoice('macos'), { engine: 'macos' });
  assert.throws(() => parseArgs(['a.json', '--wat']));
});

test('normaliseScript validates steps and defaults', () => {
  const s = normaliseScript({ url: 'http://x', scenes: [{ say: 'Hi', steps: [{ click: 'a' }] }] });
  assert.equal(s.scenes[0].caption, 'Hi');
  assert.equal(s.viewport.width, 1280);
  assert.throws(() => normaliseScript({ url: 'http://x', scenes: [{ say: 'a', steps: [{ click: 'a', hover: 'b' }] }] }), /exactly one/);
  assert.throws(() => normaliseScript({ url: 'http://x', scenes: [{ say: 'a', steps: [{ fill: 'a' }] }] }), /selector, text/);
  assert.throws(() => normaliseScript({ scenes: [{ say: 'a' }] }), /url/);
  assert.throws(() => normaliseScript({ url: 'u', scenes: [{}] }), /say/);
});

test('openai without a key falls back to macos and says so', () => {
  const t = resolveTts({ engine: 'openai', voice: 'nova', language: 'da' }, { getKey: () => null, platform: 'darwin' });
  assert.equal(t.engine, 'macos');
  assert.equal(t.voice, 'Sara');
  assert.match(t.notes[0], /falling back to macos/);
});

test('openai with a key keeps defaults and the key', () => {
  const t = resolveTts({ engine: 'openai' }, { getKey: () => 'k', platform: 'darwin' });
  assert.deepEqual([t.engine, t.voice, t.model, t.key, t.notes.length], ['openai', 'coral', 'gpt-4o-mini-tts', 'k', 0]);
});

test('macos picks a voice by language; unknown engine throws', () => {
  assert.equal(resolveTts({ engine: 'macos', language: 'en' }).voice, 'Samantha');
  assert.equal(resolveTts({ engine: 'macos', voice: 'Alex' }).voice, 'Alex');
  assert.throws(() => resolveTts({ engine: 'nope' }), /Unknown TTS engine/);
});

const piperDirs = [];
test.after(() => piperDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const piperDeps = (models = ['da_DK-talesyntese-medium', 'en_US-lessac-medium'], bin = '/opt/pipx/bin/piper') => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-piper-'));
  piperDirs.push(cacheDir);
  for (const m of models) for (const ext of ['.onnx', '.onnx.json']) fs.writeFileSync(path.join(cacheDir, m + ext), '');
  return { cacheDir, which: (name) => (name === 'piper' ? bin : null) };
};

test('with no engine chosen, Danish narrates with Piper talesyntese', () => {
  const deps = piperDeps();
  const t = resolveTts({ language: 'da' }, deps);
  assert.deepEqual([t.engine, t.model, t.voice, t.bin], ['piper', 'da_DK-talesyntese-medium', path.join(deps.cacheDir, 'da_DK-talesyntese-medium.onnx'), '/opt/pipx/bin/piper']);
});

test('with no engine chosen, English narrates with Piper lessac', () => {
  const deps = piperDeps();
  const t = resolveTts({}, deps);
  assert.deepEqual([t.engine, t.model, t.voice], ['piper', 'en_US-lessac-medium', path.join(deps.cacheDir, 'en_US-lessac-medium.onnx')]);
});

test('missing piper stops the run and points at setup.sh, never another voice', () => {
  assert.throws(() => resolveTts({ language: 'da' }, piperDeps(undefined, null)), /Piper is not installed.*scripts\/setup\.sh/);
});

test('a missing model for the language stops the run and points at setup.sh', () => {
  const deps = piperDeps(['en_US-lessac-medium']);
  assert.throws(() => resolveTts({ language: 'da' }, deps), /da_DK-talesyntese-medium is missing.*scripts\/setup\.sh/);
  assert.equal(resolveTts({ language: 'en' }, deps).model, 'en_US-lessac-medium');
});

test('a language with no pinned Piper voice asks for an explicit voice', () => {
  assert.throws(() => resolveTts({ language: 'de' }, piperDeps()), /No Piper voice is pinned for language "de"/);
});

test('an explicit piper model path is used as given', () => {
  const deps = piperDeps(['custom-voice']);
  const file = path.join(deps.cacheDir, 'custom-voice.onnx');
  const t = resolveTts({ engine: 'piper', voice: file, language: 'de' }, deps);
  assert.deepEqual([t.voice, t.model], [file, 'custom-voice']);
});

test('srt formatting', () => {
  assert.equal(srtTime(3661.5), '01:01:01,500');
  assert.equal(toSrt([{ start: 0, end: 1.25, text: 'A' }]), '1\n00:00:00,000 --> 00:00:01,250\nA\n');
});

test('the API key is not enumerable, so it cannot leak through logging', () => {
  const t = resolveTts({ engine: 'openai' }, { getKey: () => 'sk-secret', platform: 'darwin' });
  assert.equal(t.key, 'sk-secret');
  assert.ok(!JSON.stringify(t).includes('sk-secret'));
});

test('openai engine posts the documented speech request (fetch stubbed)', async () => {
  const { synthesize } = await import('../lib/tts.mjs');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const real = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(new Uint8Array([1, 2, 3])); };
  try {
    const tts = resolveTts({ engine: 'openai', voice: 'nova', instructions: 'Tal roligt', language: 'da' }, { getKey: () => 'sk-x', platform: 'darwin' });
    const out = `${os.tmpdir()}/vw-test-${process.pid}.mp3`;
    await synthesize(tts, 'Hej', out);
    const body = JSON.parse(seen.init.body);
    assert.equal(seen.url, 'https://api.openai.com/v1/audio/speech');
    assert.equal(seen.init.headers.Authorization, 'Bearer sk-x');
    assert.deepEqual([body.model, body.voice, body.input, body.instructions], ['gpt-4o-mini-tts', 'nova', 'Hej', 'Tal roligt']);
    assert.equal(fs.statSync(out).size, 3);
    fs.rmSync(out);
  } finally { globalThis.fetch = real; }
});

test('parseToml handles single quotes and quotes inside trailing comments', () => {
  assert.deepEqual(parseToml("voice = 'coral'\nengine = \"openai\" # the \"best\" one\n"), { voice: 'coral', engine: 'openai' });
});

test('relative first goto without url is rejected', () => {
  assert.throws(() => normaliseScript({ scenes: [{ say: 'a', steps: [{ goto: '/x' }] }] }), /absolute/);
});

test('a broken config line throws instead of being ignored', () => {
  assert.throws(() => parseToml('engine = "openai'), /unclosed quote/);
});

test('openai HTTP failure carries only status and code, flagged as an openai error', async () => {
  const { synthesize } = await import('../lib/tts.mjs');
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'invalid_api_key', message: 'Incorrect API key provided: sk-sec****' } }), { status: 401 });
  try {
    const tts = resolveTts({ engine: 'openai' }, { getKey: () => 'sk-secret', platform: 'darwin' });
    await assert.rejects(synthesize(tts, 'Hi', '/dev/null'), (e) => e.openai === true && e.message === 'OpenAI speech API 401 (invalid_api_key)');
  } finally { globalThis.fetch = real; }
});
