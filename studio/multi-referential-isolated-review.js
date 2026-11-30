'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { renderReferentialSqlReview } = require('./multi-referential-sql-review');
const { createMultiReferentialManifest } = require('./multi-referential-manifest');

async function generateMultiReferentialIsolatedReview(input, reader, options = {}) {
  const manifest = await createMultiReferentialManifest(input, reader);
  if (!manifest.compositeReviewComplete) {
    throw new Error('Revisión referencial compuesta incompleta');
  }
  const sqlReview = renderReferentialSqlReview(manifest);
  const directory = await fs.mkdtemp(path.join(options.tempRoot || os.tmpdir(),
    'sbn-forge-referential-review-'));
  try {
    const filename = 'referential-review.json';
    const content = JSON.stringify(manifest, null, 2) + '\n';
    await fs.writeFile(path.join(directory, filename), content, { flag: 'wx', mode: 0o600 });
    const sqlFilename = 'referential-sql-review.json';
    const sqlContent = JSON.stringify(sqlReview, null, 2) + '\n';
    await fs.writeFile(path.join(directory, sqlFilename), sqlContent, { flag: 'wx', mode: 0o600 });
    return { kind: 'studio.multitable.isolated-referential-review', directory,
      artifacts: [{ path: filename, bytes: Buffer.byteLength(content) },
        { path: sqlFilename, bytes: Buffer.byteLength(sqlContent) }],
      manifestHash: manifest.manifestHash, executable: false, certified: false,
      databaseModified: false, generationAuthorized: false,
      installationAuthorized: false, publicationAuthorized: false };
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
}
module.exports = { generateMultiReferentialIsolatedReview };
