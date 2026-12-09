'use strict';
const crypto=require('node:crypto');
const {consolidateCompositeC10Evidence}=require('./composite-pg-c10-consolidation');
const {createCompositeSharedReservationContract}=require('./composite-pg-c10-shared-reservation');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash=/^[a-f0-9]{64}$/;
function reviewCompositeD1Historical(input,authorization,connection,outcome,now=Date.now()){
 const at=outcome?.observedAt;
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(at)||at>now){throw new Error('COMPOSITE_D1_HISTORY_TIME_INVALID');}
 const historical=consolidateCompositeC10Evidence(input,authorization,connection,outcome,at);
 const report={kind:'studio.composite.pg.d1.historical-review',version:1,historicalEvidenceHash:historical.evidenceHash,
 historicalAt:at,reviewedAt:now,authorizationExpired:now>=authorization.approval.expiresAt,
 status:'RECONCILIATION_REQUIRED',historicalChainMatched:true,independentTimestampVerified:false,
 independentOutcomeVerified:false,automaticRetryAllowed:false,lockReleaseAllowed:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function reviewCompositeD1LedgerInventory(inventory,now=Date.now()){
 const contract=createCompositeSharedReservationContract();
 if(!inventory||inventory.contractHash!==contract.contractHash||!Number.isSafeInteger(now)||
 !Number.isSafeInteger(inventory.observedAt)||inventory.observedAt>now||now-inventory.observedAt>60000||
 !Array.isArray(inventory.entries)){throw new Error('COMPOSITE_D1_LEDGER_INVALID');}
 const names=new Set(),ids=new Set(),blockers=new Set();
 for(const entry of inventory.entries){
 if(!entry||typeof entry.name!=='string'||names.has(entry.name)||entry.regularFile!==true||entry.reparsePoint!==false||
 typeof entry.sha256!=='string'||!hash.test(entry.sha256)){throw new Error('COMPOSITE_D1_LEDGER_ENTRY_INVALID');}
 names.add(entry.name);
 if(entry.name===contract.lockFile||contract.legacyLocks.includes(entry.name)){blockers.add('LOCK_PRESENT');continue;}
 const match=/^(authorization|c5|c7|c8|c9)-([a-f0-9-]+)\.json$/.exec(entry.name);
 if(!match||!uuid.test(match[2])){blockers.add('UNKNOWN_ENTRY');continue;}
 if(ids.has(match[2])){blockers.add('DUPLICATE_AUTHORIZATION');}
 ids.add(match[2]);
 if(match[1]!=='authorization'){blockers.add('LEGACY_AUTHORIZATION_PRESENT');}
 }
 const report={kind:'studio.composite.pg.d1.ledger-inventory-review',version:1,contractHash:contract.contractHash,
 inventoryHash:digest(inventory),consumedIds:Object.freeze([...ids].sort()),blockers:Object.freeze([...blockers].sort()),
 declaredInventoryClear:blockers.size===0,independentAclVerified:false,independentInventoryVerified:false,
 migrationAuthorized:false,physicalReservationAcquired:false,automaticUnlockAllowed:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={reviewCompositeD1Historical,reviewCompositeD1LedgerInventory};
