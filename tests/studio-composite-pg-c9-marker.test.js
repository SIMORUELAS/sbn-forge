'use strict';
const {createCompositeC9MarkerContract}=require('../studio/composite-pg-c9-marker');
const {createCompositePgProvisioningPlan}=require('../studio/composite-pg-provisioning-plan');
test('marker contract reuses existing provisioning identity',()=>{
 const c=createCompositeC9MarkerContract();
 expect(c.marker).toEqual(createCompositePgProvisioningPlan().marker);
 expect(c.columns.map(x=>x.name)).toEqual(['database_name','purpose','enabled']);
});
test('marker starts disabled and cannot authorize execution',()=>{
 const c=createCompositeC9MarkerContract();
 expect(c.seedSql).toContain(",'composite-api-integration',false)");
 expect(c).toMatchObject({activationAuthorized:false,executable:false,certified:false});
});
