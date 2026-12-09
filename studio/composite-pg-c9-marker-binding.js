'use strict';
const crypto=require('node:crypto');
const {reviewCompositeC9Approval}=require('./composite-pg-c9-approval');
const {reviewCompositeC9Marker}=require('./composite-pg-c9-marker');
function reviewCompositeC9MarkerBinding(history,base,extended,authorization,observation,signature,now=Date.now()){
 const approval=reviewCompositeC9Approval(history,base,extended,authorization,now);
 const marker=reviewCompositeC9Marker(base,extended,observation,now);
 const payload={purpose:'forge-c9-marker-binding-v1',authorizationId:approval.authorizationId,
 approvalReviewHash:approval.reviewHash,markerReviewHash:marker.reviewHash};
 const signer=authorization.trustPolicy.signers.find(s=>s.id===approval.signerId);
 if(!marker.declaredPrivilegesMatched||typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||
 !crypto.verify(null,Buffer.from(JSON.stringify(payload)),crypto.createPublicKey(signer.publicKey),Buffer.from(signature,'base64'))){
   throw new Error('COMPOSITE_C9_MARKER_BINDING_INVALID');
 }
 const report={kind:'studio.composite.pg.c9.marker-binding',version:1,...payload,signatureVerified:true,
 independentEvidenceVerified:false,independentTrustAnchorVerified:false,markerConstraintsVerified:false,
 effectivePrivilegesVerified:false,credentialActivationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex')});
}
module.exports={reviewCompositeC9MarkerBinding};
