'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD4Authorization}=require('../studio/composite-pg-d4-authorization');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function setup(){
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const now=100000;
 const signer={id:'admin',publicKey:publicKey.export({type:'spki',format:'pem'}),fingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'),enabled:true,revoked:false,validFrom:0,validUntil:200000,operations:['prepare']};
 const policy={version:1,purpose:'forge-d4-trust-v1',validFrom:0,validUntil:200000,signers:[signer]};
 const approval={version:1,purpose:'forge-d4-operation-v1',policyHash:digest(policy),resource:'forge-cluster-55439',operation:'prepare',stateHash:'a'.repeat(64),authorizationId:crypto.randomUUID(),signerId:'admin',issuedAt:now-1,expiresAt:now+1000};
 return {policy,pinnedPolicyHash:digest(policy),approval,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64'),expectedOperation:'prepare',expectedStateHash:approval.stateHash,now,privateKey};
}
function resign(x){
 x.pinnedPolicyHash=digest(x.policy);x.approval.policyHash=x.pinnedPolicyHash;
 x.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.approval)),x.privateKey).toString('base64');
}
test('D4 valid declared approval remains nonauthorizing',()=>{expect(reviewCompositeD4Authorization(setup())).toMatchObject({signatureVerified:true,physicalOperationAuthorized:false,independentTrustAnchorVerified:false,authorizationConsumed:false});});
test.each([['revoked',true],['enabled',false],['operations',['startup']]])('D4 rejects unauthorized signer %s',(field,value)=>{const x=setup();x.policy.signers[0][field]=value;resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNER_UNAUTHORIZED');});
test.each([['resource','other'],['operation','startup'],['stateHash','b'.repeat(64)],['expiresAt',100000],['issuedAt',100001],['authorizationId','bad'],['purpose','other']])('D4 rejects scope or time mismatch %s',(field,value)=>{const x=setup();x.approval[field]=value;resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_APPROVAL_INVALID');});
test('D4 rejects changed policy pin',()=>{const x=setup();x.policy.signers[0].revoked=true;expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_POLICY_INVALID');});
test('D4 rejects duplicate signer',()=>{const x=setup();x.policy.signers.push({...x.policy.signers[0]});resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNER_INVALID');});
test('D4 rejects duplicate key under another ID',()=>{const x=setup();x.policy.signers.push({...x.policy.signers[0],id:'other'});resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNER_INVALID');});
test('D4 rejects altered signature payload',()=>{const x=setup();x.approval.expiresAt--;expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNATURE_INVALID');});
test('D4 rejects expired policy',()=>{const x=setup();x.now=200000;expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_POLICY_INVALID');});
