'use strict';
const crypto=require('node:crypto');
const {reviewCompositeBinaryReference}=require('./composite-pg-binary-reference-review');
const {reviewCompositeC5Provenance}=require('./composite-pg-c5-provenance-review');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD2Distribution(input,observation,now=Date.now()){
 const binary=reviewCompositeBinaryReference(input);
 const provenance=reviewCompositeC5Provenance({...input,now});
 if(!observation||observation.binaryReviewHash!==binary.reviewHash||
 observation.provenanceReviewHash!==provenance.reviewHash||
 !Number.isSafeInteger(observation.observedAt)||observation.observedAt>now||now-observation.observedAt>60000||
 observation.packageSha256!==binary.packageSha256||observation.release!==binary.release||
 !Array.isArray(observation.extractedFiles)||observation.extractedFiles.length!==binary.binaries.length||
 digest(observation.extractedFiles)!==input.manifest.extractionEvidenceHash){
 throw new Error('COMPOSITE_D2_DISTRIBUTION_INVALID');}
 for(const expected of binary.binaries){
 const matches=observation.extractedFiles.filter(f=>f?.name===expected.name);
 if(matches.length!==1||matches[0].sha256!==expected.sha256||matches[0].bytes!==expected.bytes||
 matches[0].machine!=='AMD64'||matches[0].regularFile!==true||matches[0].reparsePoint!==false){
 throw new Error('COMPOSITE_D2_EXTRACTION_MISMATCH');}
 }
 const report={kind:'studio.composite.pg.d2.distribution-review',version:1,binaryReviewHash:binary.reviewHash,
 provenanceReviewHash:provenance.reviewHash,observationHash:digest(observation),release:binary.release,
 declaredExtractionMatched:true,signatureVerified:true,independentTrustAnchorVerified:false,
 packageAuthenticityVerified:false,physicalExtractionVerified:false,patchLevelVerified:false,
 clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD2Distribution};
