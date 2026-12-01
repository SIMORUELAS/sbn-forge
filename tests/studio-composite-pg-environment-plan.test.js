'use strict';

const crypto = require('node:crypto');
jest.mock('../studio/composite-pg-preflight', () => ({ preflightCompositePg: jest.fn() }));
const { preflightCompositePg } = require('../studio/composite-pg-preflight');
const { createCompositeDisposableEnvironmentPlan } = require('../studio/composite-pg-disposable-environment-plan');
const { createCompositeInitializationContract, correlateCompositeClusterIdentifiers } = require('../studio/composite-pg-initialization-contract');
const { createCompositeAdministrativeResourcePlan } = require('../studio/composite-pg-administrative-resource-plan');
const { reviewCompositeProvisioning } = require('../studio/composite-pg-provisioning-review');

describe('composite PostgreSQL environment preparation', () => {
  const options = { physicalIdentifier: '123', liveIdentifier: '123', connection: {} };
  const session = { database: 'sbn_forge_composite_test', role: 'sbn_forge_composite_runner',
    sessionVerified: true, privilegesVerified: true, emptySchemaVerified: true,
    readOnly: true, databaseModified: false,
    sessionIdentifierHash: crypto.createHash('sha256').update('123').digest('hex') };

  beforeEach(() => {
    preflightCompositePg.mockReset();
    preflightCompositePg.mockResolvedValue(session);
  });

  test.each([
    [createCompositeDisposableEnvironmentPlan, 'environmentPlanHash'],
    [createCompositeInitializationContract, 'contractHash'],
    [createCompositeAdministrativeResourcePlan, 'administrativePlanHash']
  ])('produces deterministic non-executable contract %#', (create, key) => {
    const result = create();
    const { [key]: hash, ...payload } = result;
    expect(hash).toBe(crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
    expect(create()).toEqual(result);
    expect(result.executable).toBe(false);
    expect(result.provisioningAuthorized).toBe(false);
    expect(result.fixtureExecutionAuthorized).toBe(false);
  });

  test('links all preparation contracts', () => {
    const environment = createCompositeDisposableEnvironmentPlan();
    const initialization = createCompositeInitializationContract();
    const admin = createCompositeAdministrativeResourcePlan();
    expect(initialization.environmentPlanHash).toBe(environment.environmentPlanHash);
    expect(admin.initializationContractHash).toBe(initialization.contractHash);
    expect(admin.provisioningPlanHash).toBe(environment.provisioningPlanHash);
  });

  test('matching identifiers do not establish independent identity', () => {
    const result = correlateCompositeClusterIdentifiers(options);
    expect(result.identifiersMatched).toBe(true);
    expect(result.independentEvidenceVerified).toBe(false);
    expect(result.disposableInstanceVerified).toBe(false);
  });

  test('mismatch blocks preflight', async () => {
    await expect(reviewCompositeProvisioning({ ...options, liveIdentifier: '124' })).rejects.toThrow('COMPOSITE_PHYSICAL_LIVE_IDENTITY_MISMATCH');
    expect(preflightCompositePg).not.toHaveBeenCalled();
  });

  test.each(['sessionVerified', 'privilegesVerified', 'emptySchemaVerified', 'readOnly'])('rejects missing %s', async field => {
    preflightCompositePg.mockResolvedValue({ ...session, [field]: false });
    await expect(reviewCompositeProvisioning(options)).rejects.toThrow('COMPOSITE_PROVISIONING_PREFLIGHT_INVALID');
  });

  test('rejects wrong database', async () => {
    preflightCompositePg.mockResolvedValue({ ...session, database: 'other' });
    await expect(reviewCompositeProvisioning(options)).rejects.toThrow('COMPOSITE_PROVISIONING_PREFLIGHT_INVALID');
  });

  test('rejects mismatched runner identity', async () => {
    preflightCompositePg.mockResolvedValue({ ...session, sessionIdentifierHash: 'wrong' });
    await expect(reviewCompositeProvisioning(options)).rejects.toThrow('COMPOSITE_PROVISIONING_PREFLIGHT_INVALID');
  });

  test('propagates preflight failure', async () => {
    preflightCompositePg.mockRejectedValue(new Error('denied'));
    await expect(reviewCompositeProvisioning(options)).rejects.toThrow('denied');
  });

  test('hashes report without authorizing execution', async () => {
    const report = await reviewCompositeProvisioning(options);
    const { evidenceHash, ...payload } = report;
    expect(evidenceHash).toBe(crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
    expect(report.privilegesVerified).toBe(true);
    expect(report.runnerSessionIdentifierMatched).toBe(true);
    expect(preflightCompositePg).toHaveBeenCalledWith({ expectedIdentifier: '123' });
    expect(report.independentInstanceIdentityVerified).toBe(false);
    expect(report.fixtureExecutionAuthorized).toBe(false);
    expect(report.certified).toBe(false);
  });
});
