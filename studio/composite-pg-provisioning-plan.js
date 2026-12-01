'use strict';
const crypto = require('node:crypto');

function createCompositePgProvisioningPlan() {
  const plan = {
    kind: 'studio.composite.pg.provisioning-plan', version: 1,
    target: { database: 'sbn_forge_composite_test', role: 'sbn_forge_composite_runner',
      schema: 'product_hub', dedicatedLocalInstanceRequired: true },
    prerequisites: [
      'Independently verify disposable local PostgreSQL instance identity',
      'Require explicit administrator approval before provisioning',
      'Reject existing database or role; never reuse or drop existing resources',
      'Provision runner without administrative attributes or role memberships',
      'Revoke PUBLIC database CONNECT, CREATE and TEMP and external schema CREATE privileges in the test database',
      'Keep authorization marker owned by an independent administrator',
      'Grant runner CONNECT on the dedicated database',
      'Grant runner USAGE on public and SELECT only on authorization marker',
      'Grant runner USAGE and CREATE on product_hub only',
      'Verify effective privileges before executing any fixture DDL'
    ],
    marker: { schema: 'public', table: 'sbn_forge_composite_test_authorization',
      databaseName: 'sbn_forge_composite_test', purpose: 'composite-api-integration',
      independentAuthorizationRequired: true },
    fixtureSql: [
      'CREATE TABLE product_hub.products (id uuid PRIMARY KEY, organization_id uuid NOT NULL, name text NOT NULL, CONSTRAINT products_org_id_unique UNIQUE (organization_id, id))',
      'CREATE TABLE product_hub.items (id uuid PRIMARY KEY, organization_id uuid NOT NULL, product_id uuid NOT NULL, name text NOT NULL, CONSTRAINT items_product_fk FOREIGN KEY (organization_id, product_id) REFERENCES product_hub.products (organization_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT NOT DEFERRABLE)'
    ],
    executionPolicy: { syntheticDataOnly: true, transactionRollbackRequired: true,
      existingObjectsForbidden: true, credentialsIncluded: false },
    executable: false, provisioningAuthorized: false, databaseModified: false,
    certified: false, installationAuthorized: false, publicationAuthorized: false
  };
  return { ...plan, planHash: crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex') };
}
module.exports = { createCompositePgProvisioningPlan };
