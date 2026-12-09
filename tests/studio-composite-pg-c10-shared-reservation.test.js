'use strict';
const crypto=require('node:crypto');
const {createCompositeSharedReservationContract,rehearseCompositeSharedReservation,reserveCompositeSharedPhysical}=require('../studio/composite-pg-c10-shared-reservation');
const request=stage=>({stage,authorizationId:crypto.randomUUID(),reviewHash:'a'.repeat(64),expiresAt:Date.now()+60000});
test('shared contract deterministic and disabled',()=>{const c=createCompositeSharedReservationContract();expect(c).toEqual(createCompositeSharedReservationContract());expect(c).toMatchObject({lockFile:'forge-cluster-55439.lock',executable:false,legacyMigrationVerified:false});});
test.each(['C5','C7','C8','C9','C10'])('shared lock blocks second stage after %s',async stage=>{
 const r=await rehearseCompositeSharedReservation([request(stage),request('C10')]);
 expect(r).toMatchObject({results:['RESERVED','RESOURCE_BUSY'],lockRetained:true,consumedCount:1,physicalReservationAcquired:false});
});
test('interruption retains lock',async()=>{expect(await rehearseCompositeSharedReservation([request('C5'),request('C9')],{interruptAfterConsumption:true})).toMatchObject({results:['INTERRUPTED_LOCK_RETAINED','RESOURCE_BUSY'],consumedCount:1});});
test('expired request retains lock without consumption',async()=>{expect(await rehearseCompositeSharedReservation([{...request('C7'),expiresAt:0},request('C8')])).toMatchObject({results:['EXPIRED_LOCK_RETAINED','RESOURCE_BUSY'],consumedCount:0});});
test.each(['stage','authorizationId','reviewHash','expiresAt'])('rejects malformed %s',async field=>{await expect(rehearseCompositeSharedReservation([{...request('C5'),[field]:'bad'},request('C10')])).rejects.toThrow('COMPOSITE_SHARED_REQUEST_INVALID');});
test('physical reservation blocked',()=>{expect(()=>reserveCompositeSharedPhysical()).toThrow('COMPOSITE_SHARED_PHYSICAL_LEDGER_DISABLED');});
