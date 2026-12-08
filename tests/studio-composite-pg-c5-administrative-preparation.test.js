'use strict';
const { planCompositeC5AdministrativePreparation } = require('../studio/composite-pg-c5-administrative-preparation');
function fixture() {
  return {
    rootDirectory: 'C:\\SBN_FORGE_TEST', accountExists: false, accountEnabled: null,
    dataExists: false, evidenceExists: false,
    directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
      'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
      .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false }))
  };
}
test('fresh inventory yields only non-executable preparation descriptors', () => {
  const input = fixture();
  input.resourceCreationAuthorized = true;
  const result = planCompositeC5AdministrativePreparation(input);
  expect(result.actions).toHaveLength(12);
  expect(result.actions[0].type).toBe('create-disabled-local-account');
  expect(result.actions.some(action => action.name === 'data')).toBe(false);
  expect(result.resourceCreationAuthorized).toBe(false);
  expect(result.accountEnableAllowed).toBe(false);
  expect(result.planHash).toBe(planCompositeC5AdministrativePreparation(input).planHash);
});
test.each(['partial', 'blocked', 'review-required'])('does not adopt %s resources', state => {
  const input = fixture();
  input.accountExists = true;
  input.accountEnabled = state === 'blocked';
  if (state === 'review-required') {
    input.evidenceExists = true;
    input.directories.forEach(entry => { entry.exists = true; entry.isDirectory = true; });
  }
  const result = planCompositeC5AdministrativePreparation(input);
  expect(result.state).toBe(state);
  expect(result.actions).toHaveLength(0);
});
test('existing data prevents preparation', () => {
  const input = fixture();
  input.dataExists = true;
  expect(planCompositeC5AdministrativePreparation(input).actions).toHaveLength(0);
});
