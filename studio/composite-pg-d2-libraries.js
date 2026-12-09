'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD2Security}=require('./composite-pg-d2-security');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function reviewCompositeD2Libraries(input,observation,policy,libraries,now=Date.now()){
 const prior=reviewCompositeD2Security(input,observation,policy,now);
 if(!libraries||libraries.securityReviewHash!==prior.reviewHash||
 libraries.observedAt!==observation.observedAt||!Array.isArray(libraries.files)||
 !Array.isArray(policy.libraryReference)||!policy.libraryReference.length||
 !Array.isArray(policy.publisherPins)||!policy.publisherPins.length||
 !policy.publisherPins.every(hash)){throw new Error('COMPOSITE_D2_LIBRARY_INVALID');}
 const expected=new Map();
 for(const f of [...input.reference.binaries,...policy.libraryReference]){
 if(!f||typeof f.name!=='string'||!/^[a-z0-9_.-]+\.(exe|dll)$/i.test(f.name)||
 expected.has(f.name.toLowerCase())||!hash(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<=0){
 throw new Error('COMPOSITE_D2_LIBRARY_REFERENCE_INVALID');}
 expected.set(f.name.toLowerCase(),f);
 }
 if(!policy.libraryReference.every(f=>/\.dll$/i.test(f.name))){throw new Error('COMPOSITE_D2_LIBRARY_REFERENCE_INVALID');}
 const blockers=[...prior.blockers];
 for(const f of libraries.files){
 const ref=typeof f?.name==='string'?expected.get(f.name.toLowerCase()):undefined;
 if(!ref||f.sha256!==ref.sha256||f.bytes!==ref.bytes||f.machine!=='AMD64'||
 f.regularFile!==true||f.reparsePoint!==false){throw new Error('COMPOSITE_D2_LIBRARY_MISMATCH');}
 expected.delete(f.name.toLowerCase());
 if(f.signatureStatus!=='Valid'||!policy.publisherPins.includes(f.signerCertificateSha256)){
 blockers.push('PUBLISHER_SIGNATURE_REVIEW_REQUIRED:'+f.name.toLowerCase());}
 }
 if(expected.size){throw new Error('COMPOSITE_D2_LIBRARY_MISMATCH');}
 const report={kind:'studio.composite.pg.d2.library-review',version:1,securityReviewHash:prior.reviewHash,
 observationHash:digest(libraries),declaredInventoryMatched:true,blockers:Object.freeze(blockers),
 declaredPublisherMatched:blockers.length===0,independentPublisherVerified:false,dependencyClosureVerified:false,
 physicalFilesVerified:false,clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD2Libraries};
