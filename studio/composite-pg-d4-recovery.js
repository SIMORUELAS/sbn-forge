'use strict';
const crypto=require('node:crypto');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const operations=['prepare','initialize','startup','create-database','create-role','grant-privileges','activate-credential','rehearse'];
function reviewCompositeD4Recovery({lock,consumption,observation,receipt,trust,now=Date.now()}={}){
 if(!lock||lock.version!==1||!uuid(lock.authorizationId)||!operations.includes(lock.operation)||!hash(lock.reviewHash)||
 !observation||observation.lockHash!==digest(lock)||!Number.isSafeInteger(now)||
 !Number.isSafeInteger(observation.observedAt)||observation.observedAt>now||now-observation.observedAt>60000||
 typeof observation.operationActive!=='boolean'||typeof observation.storageProtected!=='boolean'||
 !['completed','failed','unknown','not-started'].includes(observation.outcome)||
 !hash(observation.evidenceHash)){
 throw new Error('COMPOSITE_D4_RECOVERY_OBSERVATION_INVALID');}
 const blockers=[];
 if(!consumption||digest(consumption)!==digest(lock)){blockers.push('CONSUMPTION_MISSING_OR_MISMATCHED');}
 if(observation.operationActive){blockers.push('OPERATION_ACTIVE');}
 if(!observation.storageProtected){blockers.push('STORAGE_PROTECTION_UNCONFIRMED');}
 if(!['completed','failed','not-started'].includes(observation.outcome)){blockers.push('OUTCOME_UNCERTAIN');}
 const p=receipt?.payload;
 if(!p||p.version!==1||p.purpose!=='forge-d4-recovery-v1'||p.resource!=='forge-cluster-55439'||
 p.authorizationId!==lock.authorizationId||p.lockHash!==digest(lock)||
 p.consumptionHash!==(consumption?digest(consumption):null)||p.observationHash!==digest(observation)||
 p.decision!=='review-release'||!Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||
 p.issuedAt<observation.observedAt||p.issuedAt>now||p.expiresAt<=now||p.expiresAt-p.issuedAt>60000){
 throw new Error('COMPOSITE_D4_RECOVERY_RECEIPT_INVALID');}
 let key;
 try{key=crypto.createPublicKey(trust.publicKey);}catch{throw new Error('COMPOSITE_D4_RECOVERY_SIGNER_INVALID');}
 const fingerprint=crypto.createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
 if(key.asymmetricKeyType!=='ed25519'||fingerprint!==trust.pinnedFingerprint||
 typeof receipt.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(receipt.signature)||
 !crypto.verify(null,Buffer.from(JSON.stringify(p)),key,Buffer.from(receipt.signature,'base64'))){
 throw new Error('COMPOSITE_D4_RECOVERY_SIGNATURE_INVALID');}
 const report={kind:'studio.composite.pg.d4.recovery-review',version:1,authorizationId:lock.authorizationId,
 receiptHash:digest(p),signerFingerprint:fingerprint,signatureVerified:true,declaredRecoveryMatched:blockers.length===0,
 blockers:Object.freeze([...blockers,'INDEPENDENT_RECOVERY_AUTHORITY_REQUIRED','PHYSICAL_STORAGE_AND_OUTCOME_REVIEW_REQUIRED','DURABLE_RECOVERY_RECORD_REQUIRED']),
 consumptionDeletionAllowed:false,automaticUnlockAllowed:false,lockReleaseAuthorized:false,
 independentTrustAnchorVerified:false,protectedStorageVerified:false,physicalOperationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function releaseCompositeD4Physical(){throw new Error('COMPOSITE_D4_PHYSICAL_RELEASE_DISABLED');}
module.exports={reviewCompositeD4Recovery,releaseCompositeD4Physical};
