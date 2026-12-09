'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD2Distribution}=require('./composite-pg-d2-distribution');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD2Security(input,observation,policy,now=Date.now()){
 const distribution=reviewCompositeD2Distribution(input,observation,now);
 const minor=v=>typeof v==='string'&&/^15\.(0|[1-9][0-9]{0,3})$/.test(v)?Number(v.split('.')[1]):-1;
 if(!policy||policy.version!==1||policy.source!=='https://www.postgresql.org/support/versioning/'||
 policy.securitySource!=='https://www.postgresql.org/support/security/15/'||
 !Number.isSafeInteger(policy.reviewedAt)||!Number.isSafeInteger(policy.expiresAt)||
 policy.reviewedAt>now||policy.expiresAt<=now||policy.expiresAt-policy.reviewedAt>604800000||
 !Number.isSafeInteger(policy.supportEndsAt)||policy.supportEndsAt<=now||
 policy.expiresAt>policy.supportEndsAt||minor(policy.requiredRelease)<0||
 digest(policy)!==input.manifest.securityReviewHash){throw new Error('COMPOSITE_D2_SECURITY_POLICY_INVALID');}
 const blockers=[];
 if(minor(distribution.release)!==minor(policy.requiredRelease)){blockers.push('RELEASE_NOT_APPROVED');}
 const report={kind:'studio.composite.pg.d2.security-review',version:1,distributionReviewHash:distribution.reviewHash,
 policyHash:digest(policy),release:distribution.release,requiredRelease:policy.requiredRelease,
 declaredPolicyMatched:blockers.length===0,blockers:Object.freeze(blockers),independentPolicyVerified:false,
 patchLevelVerified:false,binaryAuthenticityVerified:false,clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD2Security};
