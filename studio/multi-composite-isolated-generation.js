'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { validateMultiDefinition } = require('./multi-definition-store');
const { createMultiGenerationPlan } = require('./multi-generation-plan');
const { createMultiReferentialManifest } = require('./multi-referential-manifest');
const { generateIsolatedCompositeApi } = require('../src/generators/backend/api-generator');
const { prepareIsolatedCompositeContext } = require('../src/core/isolated-composite-context');

async function generateMultiCompositeIsolated(input, reader, options = {}) {
  const definition = validateMultiDefinition(input);
  const plan = createMultiGenerationPlan(definition);
  const allowed = new Set(definition.foreignKeyGroups.flatMap(group => [
    group.fromTable + ': Clave foránea compuesta: adaptador de operaciones pendiente',
    group.fromTable + ': Clave foránea compuesta requiere contrato especializado: ' + group.name
  ]));
  const blockers = [...plan.adapter.blockers, ...plan.inventory.blockers, ...plan.composition.blockers];
  if (!plan.composition.complete || plan.compatibility.blockers.length ||
      blockers.some(blocker => !allowed.has(blocker)) ||
      !definition.foreignKeyGroups.length ||
      definition.foreignKeyGroups.some(group => group.columns.length < 2 ||
        group.fromTable === group.toTable)) {
    throw new Error('Composición referencial aislada incompatible');
  }
  const manifest = await createMultiReferentialManifest(definition, reader);
  if (!manifest.compositeReviewComplete) {
    throw new Error('Revisión referencial compuesta incompleta');
  }
  const definitions = plan.composition.orderedTables.map(table => {
    const resource = plan.adapter.resources.find(item => item.table === table);
    const candidate = { ...resource.definition, compositeRelations: resource.compositeRelations.map(group => ({
      name: group.name, targetSchema: group.targetSchema, targetTable: group.targetTable,
      columns: group.columns
    })) };
    prepareIsolatedCompositeContext(candidate);
    return candidate;
  });
  const directory = await fs.mkdtemp(path.join(options.tempRoot || os.tmpdir(), 'forge-composite-package-'));
  try {
    const artifacts = [];
    for (const candidate of definitions) {
      const result = await generateIsolatedCompositeApi(candidate, { tempRoot: directory });
      const expected = plan.inventory.artifacts.filter(item => item.table === candidate.table)
        .map(item => 'modules/' + item.path);
      const actual = result.files.map(file => file.relativePath.replace(/\\/g, '/'));
      if (actual.length !== expected.length || new Set(actual).size !== expected.length ||
          expected.some(item => !actual.includes(item))) {
        throw new Error('Inventario de artefactos incompatible: ' + candidate.table);
      }
      for (const file of result.files) {
        const relative = path.relative(directory, file.absolutePath);
        if (relative.startsWith('..') || path.isAbsolute(relative)) { throw new Error('Ruta fuera del aislamiento'); }
        const stat = await fs.lstat(file.absolutePath);
        if (!stat.isFile() || stat.isSymbolicLink()) { throw new Error('Artefacto inválido'); }
        artifacts.push({ table: candidate.table, path: relative.split(path.sep).join('/'), bytes: stat.size });
      }
    }
    await fs.writeFile(path.join(directory, 'referential-review.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    return { kind: 'studio.multitable.composite-isolated-generation', directory,
      orderedTables: plan.composition.orderedTables, artifacts, manifestHash: manifest.manifestHash,
      certified: false, databaseModified: false, installationAuthorized: false, publicationAuthorized: false };
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
}
module.exports = { generateMultiCompositeIsolated };
