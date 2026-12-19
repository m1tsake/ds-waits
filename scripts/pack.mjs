import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const stage = mkdtempSync(join(tmpdir(), 'ds-waits-build-'));
const dest = join(stage, 'package');
const sums = [];
function build(flavor) {
  const file = 'ds-waits-' + pkg.version + '-' + flavor + '.tgz';
  execFileSync('tar', ['-czf', join(output, file), '-C', stage, 'package']);
  const hash = createHash('sha256').update(readFileSync(join(output, file))).digest('hex');
  sums.push(hash + '  ' + file);
}
try {
  mkdirSync(output, {recursive:true});
  mkdirSync(dest);
  for (const name of ['package.json', 'LICENSE', ...pkg.files.filter(f => f !== 'paws')])
    cpSync(join(root, name), join(dest, name), {recursive:true});
  build('lite');
  if (process.argv[2]) {
    const source = resolve(process.argv[2]);
    for (const name of ['ort4.py', 'tokenizer.json', 'LICENSE', 'LICENSE-ModernBERT-CJE', 'python/python.exe',
      'paws-v0.4-mixed-onnx/encoder.onnx', 'paws-v0.4-mixed-onnx/heads.onnx', 'runtime/onnxruntime'])
      if (!existsSync(join(source, name))) throw Error('Missing PAWS file: ' + name);
    cpSync(source, join(dest, 'paws'), { recursive: true, filter: file =>
      !/^(?:__pycache__|\.git|\.env|.*\.pyc)$/.test(basename(file)) });
    build('paws-win-x64');
  }
  writeFileSync(join(output, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
  console.log(sums.join('\n'));
} finally {
  rmSync(stage, {recursive:true,force:true});
}
