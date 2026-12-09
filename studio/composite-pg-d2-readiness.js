'use strict';
const crypto=require('node:crypto');
const path=require('node:path').win32;
const {validateWindowsDirectory}=require('./composite-pg-local-environment-review');
const {reviewCompositeD2Libraries}=require('./composite-pg-d2-libraries');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const mutationMask=0x500d0156;
function reviewCompositeD2Readiness(input,observation,policy,libraries,access,now=Date.now()){
 const prior=reviewCompositeD2Libraries(input,observation,policy,libraries,now);
 const bin=validateWindowsDirectory(input.inventory.binDirectory);
 const root='C:\\SBN_FORGE_TEST';
 const lower=bin.toLowerCase();
 if(lower===root.toLowerCase()||lower.startsWith(root.toLowerCase()+'\\')||root.toLowerCase().startsWith(lower.replace(/\\$/,'')+'\\')){
 throw new Error('COMPOSITE_D2_PATH_OVERLAP');}
 const targets=new Map();
 let current=bin;
 while(true){
 targets.set(current.toLowerCase(),true);
 const next=path.dirname(current);
 if(next===current){break;}
 current=next;
 }
 for(const file of libraries.files){targets.set(path.join(bin,file.name).toLowerCase(),false);}
 if(!access||access.libraryReviewHash!==prior.reviewHash||access.observedAt!==observation.observedAt||
 typeof access.accountSid!=='string'||!/^S-1-5-21-\d+-\d+-\d+-\d+$/.test(access.accountSid)||
 !Array.isArray(access.entries)||access.entries.length!==targets.size){throw new Error('COMPOSITE_D2_ACCESS_INVALID');}
 const blockers=[...prior.blockers];
 for(const entry of access.entries){
 const key=typeof entry?.path==='string'?entry.path.toLowerCase():'';
 if(!targets.has(key)||entry.isDirectory!==targets.get(key)||entry.reparsePoint!==false||
 entry.accountSid!==access.accountSid||typeof entry.ownerSid!=='string'||!/^S-\d+(?:-\d+)+$/.test(entry.ownerSid)||
 !Number.isSafeInteger(entry.grantedMask)||entry.grantedMask<0||entry.grantedMask>0xffffffff){
 throw new Error('COMPOSITE_D2_ACCESS_INVALID');}
 targets.delete(key);
 if((entry.grantedMask&mutationMask)!==0||entry.ownerSid===access.accountSid){blockers.push('RUNNER_MUTATION_OR_OWNERSHIP:'+key);}
 }
 const report={kind:'studio.composite.pg.d2.readiness',version:1,libraryReviewHash:prior.reviewHash,accessObservationHash:digest(access),
 declaredReviewsMatched:blockers.length===0,blockers:Object.freeze([...blockers,'INDEPENDENT_PUBLISHER_TRUST_REQUIRED',
 'INDEPENDENT_SECURITY_POLICY_REQUIRED','PHYSICAL_PACKAGE_EXTRACTION_REQUIRED','DEPENDENCY_CLOSURE_REQUIRED',
 'INDEPENDENT_EFFECTIVE_ACCESS_REQUIRED','OTHER_PRINCIPALS_AND_TOKEN_PRIVILEGES_REQUIRED','PRE_EXECUTION_REINSPECTION_REQUIRED']),
 effectiveAccessVerified:false,physicalCertification:false,clusterInitializationAuthorized:false,startupAuthorized:false,
 installationAuthorized:false,publicationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeD2(){throw new Error('COMPOSITE_D2_PHYSICAL_EXECUTOR_DISABLED');}
module.exports={reviewCompositeD2Readiness,executeCompositeD2};
