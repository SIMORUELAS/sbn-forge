'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD1LedgerInventory}=require('./composite-pg-d1-reconciliation');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const purpose='forge-d1-ledger-admission-v1';
function reviewCompositeD1LedgerAdmission(inventory,authorization,trust,now=Date.now()){
 const ledger=reviewCompositeD1LedgerInventory(inventory,now);
 const {approval,signature}=authorization||{};
 if(!ledger.declaredInventoryClear){throw new Error('COMPOSITE_D1_LEDGER_BLOCKED');}
 if(!approval||approval.version!==1||approval.purpose!==purpose||
 typeof approval.authorizationId!=='string'||!uuid.test(approval.authorizationId)||
 approval.inventoryReviewHash!==ledger.reviewHash||!Number.isSafeInteger(approval.issuedAt)||
 !Number.isSafeInteger(approval.expiresAt)||approval.issuedAt<inventory.observedAt||
 approval.issuedAt>now||approval.expiresAt<=now||approval.expiresAt-approval.issuedAt>60000||
 approval.expiresAt>inventory.observedAt+60000){throw new Error('COMPOSITE_D1_ADMISSION_INVALID');}
 if(ledger.consumedIds.includes(approval.authorizationId)){throw new Error('COMPOSITE_D1_AUTHORIZATION_CONSUMED');}
 if(!trust||trust.purpose!==purpose||typeof trust.signerId!=='string'||!trust.signerId||
 trust.signerId!==approval.signerId||trust.enabled!==true||trust.revoked!==false||
 !Number.isSafeInteger(trust.validFrom)||!Number.isSafeInteger(trust.validUntil)||
 trust.validFrom>approval.issuedAt||trust.validUntil<approval.expiresAt){throw new Error('COMPOSITE_D1_TRUST_INVALID');}
 const key=crypto.createPublicKey(trust.publicKey);
 const fingerprint=crypto.createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
 const payload={version:1,purpose,authorizationId:approval.authorizationId,inventoryReviewHash:ledger.reviewHash,
 signerId:approval.signerId,issuedAt:approval.issuedAt,expiresAt:approval.expiresAt};
 if(key.asymmetricKeyType!=='ed25519'||fingerprint!==trust.pinnedFingerprint||
 typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||
 !crypto.verify(null,Buffer.from(JSON.stringify(payload)),key,Buffer.from(signature,'base64'))){
 throw new Error('COMPOSITE_D1_SIGNATURE_INVALID');
 }
 const report={kind:'studio.composite.pg.d1.ledger-admission-review',...payload,signerFingerprint:fingerprint,
 signatureVerified:true,declaredAuthorizationUnused:true,independentTrustAnchorVerified:false,
 independentAclVerified:false,authorizationConsumed:false,replayProtectionVerified:false,
 physicalReservationAcquired:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeD1LedgerAdmission(){throw new Error('COMPOSITE_D1_LEDGER_EXECUTOR_DISABLED');}
module.exports={reviewCompositeD1LedgerAdmission,executeCompositeD1LedgerAdmission};
