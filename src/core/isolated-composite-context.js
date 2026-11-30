'use strict';
const { createGeneratorContext } = require('./generator-context');

function prepareIsolatedCompositeContext(definition) {
  const review = createGeneratorContext(definition, { reviewOnly: true,
    generatedAt: '1970-01-01T00:00:00.000Z' });
  const groups = review.referentialContract.groups;
  if (!groups.length || groups.some(group => !group.tenantPaired || !group.mandatorySource ||
      group.targetSchema !== definition.schema)) {
    throw new Error('Contrato compuesto empresarial incompatible');
  }
  const tenant = definition.columns.find(column => column.name === 'organization_id');
  if (!tenant || tenant.nullable !== false || tenant.generated === true ||
      tenant.type.toLowerCase() !== 'uuid') {
    throw new Error('organization_id UUID obligatorio y asignable requerido');
  }
  return { ...review, security: { requireJwt: true, requireOrganizationScope: true },
    isolatedCandidate: true, executable: false, generationAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false };
}
module.exports = { prepareIsolatedCompositeContext };
