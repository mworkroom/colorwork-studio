import assert from 'node:assert/strict';
import test from 'node:test';
import { newProject } from '../src/model.ts';
import { packProject, projectJSON, readProject } from '../src/projectFormat.ts';
import {
  BackupConflictError, projectBackupName, readProjectBackup, replaceProjectBackup,
  saveBrowserSafetyCopy, writeProjectBackup,
} from '../src/fileBackup.ts';

function legacyProject() {
  const project = newProject();
  project.palette.push({ id: 'wool', label: 'A', originalColor: '#abcabc', color: '#112233' });
  project.combinations.push({ id: 'one', name: '겨울', colors: { wool: '#112233' } });
  project.activeCombinationId = 'one';
  const cell = { groupId: 'wool', sourceColor: '#abcabc', noStitch: false, uncertain: false, symbol: null };
  const cells = Array.from({length: 20}, () => Array.from({length: 20}, () => ({ ...cell })));
  cells[0][3].uncertain = true;
  cells[0][4].symbol = 'M1R';
  cells[1][5] = { ...cell, groupId: null, noStitch: true };
  cells[2][0].sourceColor = '#002244';
  const chart = {
    id: 'a', name: '요크', rows: 20, cols: 20, cells, rowStart: 1, rowStep: 2, colStart: 1, colStep: 1,
    repeat: { left: 1, right: 19, top: 0, bottom: 15 }, createdAt: 15,
    sourceWidth: 204, sourceHeight: 206, sourceImage: 'data:image/png;base64,AAAA',
    crop: {x: 1, y: 3, width: 200, height: 200}, legendNames: ['M1R'], legendSamples: {},
  };
  project.charts.push(chart, {...chart, id: 'b', rowStep: -2, rowStart: 39, colStep: -1, colStart: 20});
  return project;
}

test('Recolor v2 drops only the source images and preserves cell coordinates, edits and colors', () => {
  const original = legacyProject();
  const expected = structuredClone(original);
  for (const chart of expected.charts) delete chart.sourceImage;
  assert.deepEqual(readProject(original), original);
  const raw = projectJSON(original);
  assert.doesNotMatch(raw, /sourceImage|data:image/);
  assert.ok(raw.length < JSON.stringify(original).length / 5);
  assert.ok(original.charts[0].sourceImage);
  const restored = readProject(JSON.parse(raw));
  assert.deepEqual(restored, expected);
  assert.equal(projectJSON(restored), raw);
  assert.notEqual(restored.charts[0].cells[0][0], restored.charts[0].cells[0][1]);
  assert.deepEqual(readProject(packProject(expected)), expected);
  const blank = newProject();
  assert.deepEqual(readProject(packProject(blank)), blank);
});

test('Recolor rejects broken grid references and invalid source data', () => {
  for (const damage of [
    c => c.grid.pop(), c => c.grid[0].pop(), c => c.grid[0][0] = c.tiles.length,
    c => c.grid[1][1] = 0.5, c => c.tiles[0].symbol = 'unknown', c => c.crop.width = 999,
    c => c.sourceImage = 'data:image/png;base64,AAAA',
  ]) {
    const data = structuredClone(packProject(legacyProject()));
    damage(data.charts[0]);
    assert.equal(readProject(data), undefined);
  }
  const old = legacyProject();
  old.charts[0].sourceImage = 'broken';
  assert.equal(readProject(old), undefined);
});

test('folder backups preserve old source files, detect external changes and write compact safety copies', async () => {
  const p = legacyProject();
  const key = projectBackupName(p.id);
  const old = JSON.stringify(p);
  const files = new Map([[key, old]]);
  const dir = {
    async getFileHandle(name, options) {
      if (!options?.create && !files.has(name)) throw new DOMException('Missing', 'NotFoundError');
      return {
        getFile: async () => new Blob([files.get(name)]),
        createWritable: async () => ({ write: value => files.set(name, value), close() {} }),
      };
    },
  };
  const previous = await readProjectBackup(dir, p.id);
  assert.deepEqual(previous.project, p);
  assert.equal(files.size, 1);
  p.name = 'New';
  const saved = await writeProjectBackup(dir, p, previous.raw);
  assert.equal(saved, projectJSON(p));
  assert.equal(projectJSON((await readProjectBackup(dir, p.id)).project), saved);
  assert.ok([...files].some(([name, value]) => name.includes('-legacy-') && value === old));
  files.set(key, old);
  await assert.rejects(writeProjectBackup(dir, p, saved), BackupConflictError);
  assert.equal(files.get(key), old);
  await replaceProjectBackup(dir, p);
  await saveBrowserSafetyCopy(dir, p);
  assert.equal(files.get(key), saved);
  assert.ok([...files].some(([name, value]) => name.includes('-before-restore-') && value === saved));
});
