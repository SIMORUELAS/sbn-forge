'use strict';
const crypto=require('node:crypto');
const {reviewCompositeAdministrativeInventory}=require('./composite-pg-administrative-inventory');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD3Environment(inventory,observation,now=Date.now()){
 const prior=reviewCompositeAdministrativeInventory(inventory);
 if(!observation||observation.inventoryReviewHash!==prior.reviewHash||
 !Number.isSafeInteger(now)||!Number.isSafeInteger(observation.observedAt)||
 observation.observedAt>now||now-observation.observedAt>60000||
 observation.rootDirectory!==prior.rootDirectory||observation.driveRoot!=='C:\\'||
 typeof observation.fileSystem!=='string'||!Number.isSafeInteger(observation.freeBytes)||observation.freeBytes<0||
 typeof observation.fixedDrive!=='boolean'||typeof observation.driveReparsePoint!=='boolean'||
 typeof observation.networkMapped!=='boolean'||typeof observation.substitutedDrive!=='boolean'){
 throw new Error('COMPOSITE_D3_ENVIRONMENT_INVALID');}
 const blockers=[];
 if(prior.state!=='absent'&&prior.state!=='review-required'){blockers.push('ADMINISTRATIVE_STATE_UNSAFE_OR_PARTIAL');}
 if(observation.fileSystem!=='NTFS'||!observation.fixedDrive||observation.driveReparsePoint||
 observation.networkMapped||observation.substitutedDrive){blockers.push('UNSAFE_VOLUME');}
 if(observation.freeBytes<2147483648){blockers.push('INSUFFICIENT_FREE_SPACE');}
 for(const entry of prior.directories){
 if(entry.exists&&entry.name.includes('\\')){
 const parent=entry.name.slice(0,entry.name.lastIndexOf('\\'));
 if(!prior.directories.some(d=>d.name===parent&&d.exists)){blockers.push('INCONSISTENT_DIRECTORY_TREE');break;}
 }else if(entry.exists&&entry.name!==''&&!prior.directories.some(d=>d.name===''&&d.exists)){
 blockers.push('INCONSISTENT_DIRECTORY_TREE');break;}
 }
 const report={kind:'studio.composite.pg.d3.environment-review',version:1,inventoryReviewHash:prior.reviewHash,
 observationHash:digest(observation),state:prior.state,declaredEnvironmentMatched:blockers.length===0,
 blockers:Object.freeze(blockers),independentVolumeVerified:false,physicalResourcesVerified:false,
 resourceCreationAuthorized:false,clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD3Environment};
