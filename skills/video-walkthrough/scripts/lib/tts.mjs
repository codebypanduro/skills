import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getOpenAIKey } from './keychain.mjs';

const run = promisify(execFile);

const MACOS_VOICES = { en: 'Samantha', da: 'Sara', de: 'Anna', sv: 'Alva', nb: 'Nora', no: 'Nora', fr: 'Thomas', es: 'Monica', it: 'Alice', nl: 'Xander' };
const OPENAI_DEFAULT_VOICE = 'coral';
const OPENAI_DEFAULT_MODEL = 'gpt-4o-mini-tts';
// Same voices as the omhu-app weekly report, so PR videos and the weekly video sound alike. setup.sh pins them.
const PIPER_MODELS = { da: 'da_DK-talesyntese-medium', en: 'en_US-lessac-medium' };
export const PIPER_CACHE_DIR = path.join(os.homedir(), '.cache', 'piper');
const SETUP_HINT = 'Run scripts/setup.sh in the video-walkthrough skill folder, or choose another voice with voice=macos or voice=openai.';

/** `piper` on PATH, else in pipx's bin dir: pipx does not always put that dir on PATH. */
function findOnPath(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (name === 'piper') {
    try {
      dirs.push(execFileSync('pipx', ['environment', '--value', 'PIPX_BIN_DIR'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
    } catch { /* no pipx on PATH */ }
    dirs.push(path.join(os.homedir(), '.local', 'bin'));
  }
  for (const dir of dirs) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return file;
    } catch { /* keep looking */ }
  }
  return null;
}

function stdinRun(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, (err, _o, stderr) => (err ? reject(new Error(`${cmd} failed: ${stderr || err.message}`)) : resolve()));
    p.stdin.end(input);
  });
}

const engines = {
  openai: {
    ext: 'mp3',
    async synth({ key, voice, model, instructions, text, outFile }) {
      const body = { model, voice, input: text, response_format: 'mp3' };
      if (instructions && model.startsWith('gpt-4o')) body.instructions = instructions;
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        // OpenAI's error message can echo part of the key; report only status and error code.
        const err = (await res.json().catch(() => ({}))).error || {};
        throw Object.assign(new Error(`OpenAI speech API ${res.status}${err.code ? ` (${err.code})` : ''}`), { openai: true });
      }
      fs.writeFileSync(outFile, Buffer.from(await res.arrayBuffer()));
    },
  },
  macos: {
    ext: 'aiff',
    async synth({ voice, text, outFile }) {
      const args = ['-o', outFile, '-f', '-'];
      if (voice) args.unshift('-v', voice);
      await stdinRun('say', args, text);
    },
  },
  piper: {
    ext: 'wav',
    async synth({ bin, voice, text, outFile }) {
      await stdinRun(bin, ['--model', voice, '--output_file', outFile], text);
    },
  },
};

/**
 * Pick the engine once, up front. Piper is the default and never falls back:
 * a missing binary or model is an error. openai without a key falls back to
 * macos and says so in `notes`. Pure given its inputs, so it is testable.
 */
export function resolveTts({ engine = 'piper', voice, model, instructions, language = 'en' }, { getKey = getOpenAIKey, platform = process.platform, cacheDir = PIPER_CACHE_DIR, which = findOnPath } = {}) {
  const notes = [];
  let key = null;
  let bin;
  if (!engines[engine]) throw new Error(`Unknown TTS engine "${engine}". Use openai, macos or piper.`);
  if (engine === 'openai') {
    key = getKey();
    if (!key) {
      if (platform !== 'darwin') throw new Error('No OpenAI key (set OPENAI_API_KEY) and no macos fallback on this platform.');
      notes.push('openai engine selected but no API key found (OPENAI_API_KEY or Keychain): falling back to macos voice.');
      engine = 'macos';
      voice = undefined;
    }
  }
  if (engine === 'openai') {
    voice ||= OPENAI_DEFAULT_VOICE;
    model ||= OPENAI_DEFAULT_MODEL;
  } else if (engine === 'macos') {
    voice ||= MACOS_VOICES[language.slice(0, 2)];
  } else if (engine === 'piper') {
    bin = which('piper');
    if (!bin) throw new Error(`Piper is not installed. ${SETUP_HINT}`);
    if (!voice) {
      model = PIPER_MODELS[language.slice(0, 2)];
      if (!model) throw new Error(`No Piper voice is pinned for language "${language}". Pass voice=piper:<path to .onnx model>, or voice=macos.`);
      voice = path.join(cacheDir, `${model}.onnx`);
    } else {
      model = path.basename(voice, '.onnx');
    }
    for (const file of [voice, `${voice}.json`]) {
      if (!fs.existsSync(file)) throw new Error(`Piper model ${model} is missing (${file}). ${SETUP_HINT}`);
    }
  }
  const tts = { engine, voice, model, instructions, language, notes, ext: engines[engine].ext, bin };
  Object.defineProperty(tts, 'key', { value: key, enumerable: false }); // keeps the key out of JSON/console output
  return tts;
}

export async function synthesize(tts, text, outFile) {
  try {
    await engines[tts.engine].synth({ ...tts, key: tts.key, text, outFile });
  } catch (e) {
    if (tts.engine === 'openai') e.openai = true; // network errors too: the caller falls back to macos
    throw e;
  }
  return outFile;
}

export function probeDuration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return parseFloat(out);
}
