'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD3Quarantine}=require('./composite-pg-d3-quarantine');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD3Evidence(inventory,observation,identity,acl,evidence,trust,now=Date.now()){
 const prior=reviewCompositeD3Quarantine(inventory,observation,identity,acl,now);
 const p=evidence?.payload;
 if(!p||p.version!==1||p.purpose!=='forge-d3-quarantine-evidence-v1'||
 p.quarantineReviewHash!==prior.reviewHash||p.accountSid!==identity.sid||
 p.observedAt!==observation.observedAt||!Number.isSafeInteger(p.expiresAt)||
 p.expiresAt<=now||p.expiresAt-p.observedAt>60000||
 !Array.isArray(p.access)||p.access.length!==inventory.directories.length||
 !Array.isArray(p.tokenPrivileges)||!p.tokenPrivileges.every(v=>typeof v==='string')||
 typeof p.groupExpansionComplete!=='boolean'||p.method!=='offline-acl-model'){
 throw new Error('COMPOSITE_D3_EVIDENCE_INVALID');}
 const names=new Set(inventory.directories.map(d=>d.name));
 const blockers=[...prior.blockers];
 for(const row of p.access){
 if(!row||!names.delete(row.name)||!Number.isSafeInteger(row.grantedMask)||row.grantedMask<0||row.grantedMask>0xffffffff){
 throw new Error('COMPOSITE_D3_ACCESS_INVALID');}
 if(row.grantedMask!==0){blockers.push('QUARANTINE_ACCESS_OBSERVED:'+row.name);}
 }
 if(!p.groupExpansionComplete){blockers.push('GROUP_EXPANSION_INCOMPLETE');}
 if(p.tokenPrivileges.length){blockers.push('TOKEN_PRIVILEGES_REQUIRE_REVIEW');}
 let key;
 try{key=crypto.createPublicKey(trust.publicKey);}catch{throw new Error('COMPOSITE_D3_SIGNER_INVALID');}
 const fingerprint=crypto.createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
 if(key.asymmetricKeyType!=='ed25519'||fingerprint!==trust.pinnedFingerprint||
 typeof evidence.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(evidence.signature)||
 !crypto.verify(null,Buffer.from(JSON.stringify(p)),key,Buffer.from(evidence.signature,'base64'))){
 throw new Error('COMPOSITE_D3_SIGNATURE_INVALID');}
 const report={kind:'studio.composite.pg.d3.evidence-review',version:1,quarantineReviewHash:prior.reviewHash,
 payloadHash:digest(p),signerFingerprint:fingerprint,signatureVerified:true,declaredAccessMatched:blockers.length===0,
 blockers:Object.freeze([...blockers,'INDEPENDENT_SIGNER_TRUST_REQUIRED','LIVE_TOKEN_ACCESS_REVIEW_REQUIRED','PROTECTED_EVIDENCE_STORAGE_REQUIRED']),
 independentTrustAnchorVerified:false,effectiveAccessVerified:false,protectedStorageVerified:false,
 accountActivationAuthorized:false,resourceCreationAuthorized:false,clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD3Evidence};
