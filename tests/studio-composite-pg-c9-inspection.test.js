'use strict';
const {createCompositeC9InspectionContract,reviewCompositeC9InspectionEnvelope}=require('../studio/composite-pg-c9-inspection');
const now=100000;
function fixture(){
  const c=createCompositeC9InspectionContract();
  return {contractHash:c.contractHash,observedAt:now,results:c.queries.map(q=>({id:q.id,rows:Array.from({length:q.id==='marker'?7:1},()=>({synthetic:true}))}))};
}
test('ten fixed read only query descriptors',()=>{
  const c=createCompositeC9InspectionContract();
  expect(c.queries).toHaveLength(10);
  expect(c.queries.every(q=>q.sql.startsWith('SELECT '))).toBe(true);
  expect(c).toMatchObject({executable:false,readOnlyTransactionRequired:true,repeatableReadRequired:true});
  expect(c.queries.find(q=>q.id==='role').sql).not.toContain('rolpassword,');
});
test('coverage is not semantic or effective verification',()=>{
  expect(reviewCompositeC9InspectionEnvelope(fixture(),now)).toMatchObject({declaredCoverageMatched:true,rowSemanticsVerified:false,effectivePrivilegesVerified:false});
});
test.each(['identity','role','marker','databases','schemas','relations','markerColumns','functions'])('missing rows block coverage %s',id=>{
  const f=fixture();f.results.find(r=>r.id===id).rows=[];
  expect(reviewCompositeC9InspectionEnvelope(f,now).declaredCoverageMatched).toBe(false);
});
test.each(['hash','order','missing','expired','future'])('rejects invalid envelope %s',scenario=>{
  const f=fixture();
  if(scenario==='hash'){f.contractHash='bad';}
  if(scenario==='order'){f.results.reverse();}
  if(scenario==='missing'){f.results.pop();}
  if(scenario==='expired'){f.observedAt=39999;}
  if(scenario==='future'){f.observedAt=100001;}
  expect(()=>reviewCompositeC9InspectionEnvelope(f,now)).toThrow('COMPOSITE_C9_INSPECTION_ENVELOPE_INVALID');
});
