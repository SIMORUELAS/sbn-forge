'use strict';
const { createMultiReferentialManifest } = require('./multi-referential-manifest');

function identifier(value) {
  if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(value) ||
      Buffer.byteLength(value) > 63) {
    throw new Error('Identificador PostgreSQL no admitido');
  }
  return '"' + value + '"';
}

async function createMultiReferentialSqlReview(input, reader) {
  const manifest = await createMultiReferentialManifest(input, reader);
  return renderReferentialSqlReview(manifest);
}

function renderReferentialSqlReview(manifest) {
  if (!manifest.compositeReviewComplete) {
    throw new Error('Revisión referencial compuesta incompleta');
  }
  const schema = identifier(manifest.source.schema);
  const references = manifest.resources.flatMap(resource => resource.relations.map(relation => {
    const source = schema + '.' + identifier(resource.table);
    const target = identifier(relation.targetSchema) + '.' + identifier(relation.targetTable);
    const from = relation.columns.map(pair => identifier(pair.fromColumn)).join(', ');
    const to = relation.columns.map(pair => identifier(pair.toColumn)).join(', ');
    return { table: resource.table, constraint: relation.name,
      sqlReference: 'FOREIGN KEY (' + from + ') REFERENCES ' + target + ' (' + to + ')',
      source, existingConstraint: true };
  }));
  return { kind: 'studio.multitable.referential-sql-review', version: 1,
    manifestHash: manifest.manifestHash, references, executable: false,
    certified: false, databaseModified: false, generationAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false };
}
module.exports = { createMultiReferentialSqlReview, renderReferentialSqlReview };
