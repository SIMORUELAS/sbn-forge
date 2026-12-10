'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {persistCompositeD5Reservation,reviewCompositeD5PersistedReconciliation,reserveCompositeD5Physical}=require('../studio/composite-pg-d5-persistence');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
let root,ledger,trust,policy,request,pin,key;
beforeEach(async()=>{
 root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-d5-')));
 ledger=path.join(root,'ledger');trust=path.join(root,'trust');
 await fs.mkdir(ledger);await fs.mkdir(trust);
 const {publicKey,privateKey}=key=crypto.generateKeyPairSync('ed25519'),now=Date.now();
 policy={version:1,purpose:'forge-d4-trust-v1',validFrom:now-1000,validUntil:now+120000,signers:[{id:'admin',publicKey:publicKey.export({type:'spki',format:'pem'}),fingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'),enabled:true,revoked:false,validFrom:now-1000,validUntil:now+120000,operations:['prepare']}]};
 pin=digest(policy);
 const approval={version:1,purpose:'forge-d4-operation-v1',policyHash:pin,resource:'forge-cluster-55439',operation:'prepare',stateHash:'a'.repeat(64),authorizationId:crypto.randomUUID(),signerId:'admin',issuedAt:now,expiresAt:now+60000};
 request={approval,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64'),expectedOperation:'prepare',expectedStateHash:approval.stateHash};
 await fs.writeFile(path.join(trust,'current-policy.json'),JSON.stringify(policy));
});
afterEach(async()=>{await fs.rm(root,{recursive:true,force:true});});
const reserve=()=>persistCompositeD5Reservation(ledger,trust,pin,request);
test('D5 retains durable record and lock after return',async()=>{expect(await reserve()).toMatchObject({consumptionRecorded:true,lockRetained:true,physicalOperationAuthorized:false});expect(await fs.readdir(ledger)).toHaveLength(2);});
test('D5 competing calls cannot overwrite lock',async()=>{const results=await Promise.allSettled([reserve(),reserve()]);expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);});
test('D5 consumed UUID remains blocked after synthetic manual unlock',async()=>{await reserve();await fs.unlink(path.join(ledger,'forge-cluster-55439.lock'));await expect(reserve()).rejects.toMatchObject({code:'EEXIST'});expect(await fs.readdir(ledger)).toHaveLength(2);});
test('D5 legacy entry blocks and retains lock',async()=>{await fs.writeFile(path.join(ledger,'c5-cluster-55439.lock'),'legacy');await expect(reserve()).rejects.toThrow('COMPOSITE_D5_LEGACY_OR_UNKNOWN_ENTRY');expect(await fs.readdir(ledger)).toContain('forge-cluster-55439.lock');});
test('D5 changed policy rejected before lock',async()=>{policy.signers[0].revoked=true;await fs.writeFile(path.join(trust,'current-policy.json'),JSON.stringify(policy));await expect(reserve()).rejects.toThrow('COMPOSITE_D4_POLICY_INVALID');expect(await fs.readdir(ledger)).toHaveLength(0);});
test('D5 physical admission disabled',()=>{expect(()=>reserveCompositeD5Physical()).toThrow('COMPOSITE_D5_PHYSICAL_ADMISSION_DISABLED');});

test('D5 rejects a ledger nested under trust before acquiring a lock', async () => {
  const nested = path.join(trust, 'nested');
  await fs.mkdir(nested);
  await expect(persistCompositeD5Reservation(nested, trust, pin, request))
    .rejects.toThrow('COMPOSITE_D5_STORAGE_OVERLAP');
  expect(await fs.readdir(nested)).toEqual([]);
});

test('D5 rejects a hard-linked policy before acquiring a lock', async () => {
  await fs.link(path.join(trust, 'current-policy.json'), path.join(root, 'policy-alias.json'));
  await expect(reserve()).rejects.toThrow('COMPOSITE_D5_UNSAFE_RECORD');
  expect(await fs.readdir(ledger)).toEqual([]);
});

test('D5 rejects an invalid historical operation and retains the lock', async () => {
  const id = crypto.randomUUID();
  await fs.writeFile(path.join(ledger, 'authorization-' + id + '.json'), JSON.stringify({
    version: 1, authorizationId: id, operation: 'other', reviewHash: 'a'.repeat(64)
  }));
  await expect(reserve()).rejects.toThrow('COMPOSITE_D5_INVALID_CONSUMPTION');
  expect(await fs.readdir(ledger)).toContain('forge-cluster-55439.lock');
});

test.each(['completed', 'unknown'])('D5 reconciles persisted evidence for %s without releasing the lock', async outcome => {
  await reserve();
  const lock = JSON.parse(await fs.readFile(path.join(ledger, 'forge-cluster-55439.lock'), 'utf8'));
  const consumptionPath = path.join(ledger, 'authorization-' + lock.authorizationId + '.json');
  if (outcome === 'unknown') {await fs.unlink(consumptionPath);} // Model interruption before the consumption write.
  const now = Date.now();
  const observation = {
    lockHash: digest(lock), observedAt: now, operationActive: false,
    storageProtected: true, outcome, evidenceHash: 'b'.repeat(64)
  };
  const payload = {
    version: 1, purpose: 'forge-d4-recovery-v1', resource: 'forge-cluster-55439',
    authorizationId: lock.authorizationId, lockHash: digest(lock),
    consumptionHash: outcome === 'completed' ? digest(lock) : null, observationHash: digest(observation),
    decision: 'review-release', issuedAt: now, expiresAt: now + 60000
  };
  const recovery = {
    observation, receipt: {
      payload, signature: crypto.sign(null, Buffer.from(JSON.stringify(payload)), key.privateKey).toString('base64')
    },
    trust: { publicKey: policy.signers[0].publicKey, pinnedFingerprint: policy.signers[0].fingerprint }
  };
  const historical = { ...request, policy, pinnedPolicyHash: pin, now: request.approval.issuedAt };
  const files = await fs.readdir(ledger);
  const result = await reviewCompositeD5PersistedReconciliation(ledger, historical, recovery);
  expect(result).toMatchObject({ lockReleaseAuthorized: false, physicalOperationAuthorized: false });
  expect(result.blockers).toContain('INDEPENDENT_RECOVERY_AUTHORITY_REQUIRED');
  if (outcome === 'unknown') {
    expect(result.blockers).toContain('CONSUMPTION_MISSING_OR_MISMATCHED');
    expect(result.blockers).toContain('OUTCOME_UNCERTAIN');
  } else {
    expect(result.blockers).not.toContain('CONSUMPTION_MISSING_OR_MISMATCHED');
  }
  expect(await fs.readdir(ledger)).toEqual(files);
  await expect(reviewCompositeD5PersistedReconciliation(ledger, historical, {
    ...recovery, receipt: {
      ...recovery.receipt, payload: { ...payload, consumptionHash: 'c'.repeat(64) }
    }
  })).rejects.toThrow('COMPOSITE_D4_RECOVERY_RECEIPT_INVALID');
});

test('D5 rejects an old policy restored on disk when the independent current pin has advanced', async () => {
  const newPolicy = { ...policy, validUntil: policy.validUntil + 1000 };
  const currentPin = digest(newPolicy);
  await fs.writeFile(path.join(trust, 'current-policy.json'), JSON.stringify(newPolicy));
  await fs.writeFile(path.join(trust, 'current-policy.json'), JSON.stringify(policy));
  await expect(persistCompositeD5Reservation(ledger, trust, currentPin, request))
    .rejects.toThrow('COMPOSITE_D4_POLICY_INVALID');
  expect(await fs.readdir(ledger)).toEqual([]);
});
