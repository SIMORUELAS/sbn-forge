'use strict';
const crypto=require('node:crypto');
const {createCompositeSharedReservationContract}=require('../studio/composite-pg-c10-shared-reservation');
const {reviewCompositeD1LedgerInventory}=require('../studio/composite-pg-d1-reconciliation');
const {reviewCompositeD1LedgerAdmission,executeCompositeD1LedgerAdmission}=require('../studio/composite-pg-d1-admission');
const now=100000;
function fixture(entries=[]){
 const inventory={contractHash:createCompositeSharedReservationContract().contractHash,observedAt:now,entries};
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const purpose='forge-d1-ledger-admission-v1';
 const approval={version:1,purpose,authorizationId:crypto.randomUUID(),inventoryReviewHash:reviewCompositeD1LedgerInventory(inventory,now).reviewHash,signerId:'admin',issuedAt:now,expiresAt:now+1000};
 const trust={purpose,signerId:'admin',enabled:true,revoked:false,validFrom:now-1,validUntil:now+2000,publicKey:publicKey.export({type:'spki',format:'pem'}),pinnedFingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')};
 return {inventory,authorization:{approval,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64')},trust,privateKey};
}
const review=x=>reviewCompositeD1LedgerAdmission(x.inventory,x.authorization,x.trust,now);
test('D1 signed admission is review only',()=>{expect(review(fixture())).toMatchObject({signatureVerified:true,declaredAuthorizationUnused:true,independentTrustAnchorVerified:false,authorizationConsumed:false,replayProtectionVerified:false,executable:false});});
test.each(['purpose','authorizationId','inventoryReviewHash','expiresAt'])('D1 rejects altered approval %s',field=>{const x=fixture();x.authorization.approval[field]='bad';expect(()=>review(x)).toThrow('COMPOSITE_D1_ADMISSION_INVALID');});
test.each(['revoked','enabled','signerId','validUntil'])('D1 rejects invalid trust %s',field=>{const x=fixture();x.trust[field]='bad';expect(()=>review(x)).toThrow('COMPOSITE_D1_TRUST_INVALID');});
test('D1 rejects wrong pin',()=>{const x=fixture();x.trust.pinnedFingerprint='bad';expect(()=>review(x)).toThrow('COMPOSITE_D1_SIGNATURE_INVALID');});
test('D1 rejects wrong signature',()=>{const x=fixture();x.authorization.signature='bad';expect(()=>review(x)).toThrow('COMPOSITE_D1_SIGNATURE_INVALID');});
test('D1 rejects consumed ID even with valid signature',()=>{const x=fixture();x.inventory.entries.push({name:'authorization-'+x.authorization.approval.authorizationId+'.json',regularFile:true,reparsePoint:false,sha256:'a'.repeat(64)});x.authorization.approval.inventoryReviewHash=reviewCompositeD1LedgerInventory(x.inventory,now).reviewHash;x.authorization.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.authorization.approval)),x.privateKey).toString('base64');expect(()=>review(x)).toThrow('COMPOSITE_D1_AUTHORIZATION_CONSUMED');});
test('D1 rejects locked inventory',()=>{expect(()=>review(fixture([{name:'forge-cluster-55439.lock',regularFile:true,reparsePoint:false,sha256:'a'.repeat(64)}]))).toThrow('COMPOSITE_D1_LEDGER_BLOCKED');});
test('D1 physical admission blocked',()=>{expect(()=>executeCompositeD1LedgerAdmission()).toThrow('COMPOSITE_D1_LEDGER_EXECUTOR_DISABLED');});
