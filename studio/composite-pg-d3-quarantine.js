'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD3Environment}=require('./composite-pg-d3-environment');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sid=v=>typeof v==='string'&&/^S-1-5-21-\d+-\d+-\d+-\d+$/.test(v);
const trustedOwners=['S-1-5-18','S-1-5-32-544'];
function reviewCompositeD3Quarantine(inventory,observation,identity,acl,now=Date.now()){
 const prior=reviewCompositeD3Environment(inventory,observation,now);
 if(prior.state!=='review-required'||!identity||identity.environmentReviewHash!==prior.reviewHash||
 identity.observedAt!==observation.observedAt||identity.name!=='SBNForgePgTest'||!sid(identity.sid)||
 typeof identity.localAccount!=='boolean'||typeof identity.enabled!=='boolean'||
 !Array.isArray(identity.groupSids)||!identity.groupSids.every(v=>typeof v==='string'&&/^S-\d+(?:-\d+)+$/.test(v))||
 new Set(identity.groupSids).size!==identity.groupSids.length){throw new Error('COMPOSITE_D3_IDENTITY_INVALID');}
 const blockers=[...prior.blockers];
 if(!identity.localAccount||identity.enabled||identity.groupSids.some(v=>v!=='S-1-5-32-545')){
 blockers.push('UNSAFE_QUARANTINE_IDENTITY');}
 if(!acl||acl.identityHash!==digest(identity)||acl.observedAt!==observation.observedAt||
 !Array.isArray(acl.entries)||acl.entries.length!==inventory.directories.length){throw new Error('COMPOSITE_D3_ACL_INVALID');}
 const names=new Set(inventory.directories.map(d=>d.name));
 for(const entry of acl.entries){
 if(!entry||!names.delete(entry.name)||typeof entry.protected!=='boolean'||typeof entry.ownerSid!=='string'||
 !Array.isArray(entry.rules)||entry.rules.some(r=>!r||typeof r.sid!=='string'||typeof r.inherited!=='boolean'||
 !['Allow','Deny'].includes(r.type)||!Number.isSafeInteger(r.mask)||r.mask<0||r.mask>0xffffffff)){
 throw new Error('COMPOSITE_D3_ACL_INVALID');}
 if(!entry.protected||!trustedOwners.includes(entry.ownerSid)||entry.rules.length!==2||
 trustedOwners.some(owner=>entry.rules.filter(r=>r.sid===owner&&r.type==='Allow'&&!r.inherited&&r.mask===0x1f01ff).length!==1)){
 blockers.push('UNSAFE_QUARANTINE_ACL:'+entry.name);}
 }
 const report={kind:'studio.composite.pg.d3.quarantine-review',version:1,environmentReviewHash:prior.reviewHash,
 identityHash:digest(identity),aclHash:digest(acl),declaredQuarantineMatched:blockers.length===0,
 blockers:Object.freeze(blockers),independentIdentityVerified:false,effectiveAccessVerified:false,
 accountActivationAuthorized:false,resourceCreationAuthorized:false,clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD3Quarantine};
