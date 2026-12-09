'use strict';
const crypto=require('node:crypto');
const {reviewCompositeBinaryReference}=require('../studio/composite-pg-binary-reference-review');
const {reviewCompositeC5Provenance}=require('../studio/composite-pg-c5-provenance-review');
const {reviewCompositeD2Distribution}=require('../studio/composite-pg-d2-distribution');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const now=100000;
function setup(){
 const binaries=['postgres.exe','initdb.exe','pg_ctl.exe','pg_controldata.exe','psql.exe','pg_isready.exe'].map(name=>({name,sha256:digest(name),bytes:100}));
 const inventory={binDirectory:'C:\\PostgreSQL\\15\\bin',binaries};
 const reference={...inventory,release:'15.1',packageSha256:'a'.repeat(64)};
 const binary=reviewCompositeBinaryReference({inventory,reference});
 const extractedFiles=binaries.map(b=>({...b,machine:'AMD64',regularFile:true,reparsePoint:false}));
 const manifest={version:1,purpose:'forge-c5-postgresql-reference',binaryReviewHash:binary.reviewHash,packageSha256:reference.packageSha256,packageBytes:1000,release:reference.release,securityReviewHash:'b'.repeat(64),extractionEvidenceHash:digest(extractedFiles),issuedAt:now-1,expiresAt:now+1000};
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const input={inventory,reference,packageEvidence:{sha256:reference.packageSha256,bytes:1000},manifest,publicKey:publicKey.export({type:'spki',format:'pem'}),pinnedFingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'),signature:crypto.sign(null,Buffer.from(JSON.stringify(manifest)),privateKey).toString('base64')};
 const observation={binaryReviewHash:binary.reviewHash,provenanceReviewHash:reviewCompositeC5Provenance({...input,now}).reviewHash,observedAt:now,packageSha256:reference.packageSha256,release:reference.release,extractedFiles};
 return {input,observation,privateKey};
}
const review=x=>reviewCompositeD2Distribution(x.input,x.observation,now);
test('D2 declared distribution matches without physical certification',()=>{expect(review(setup())).toMatchObject({declaredExtractionMatched:true,packageAuthenticityVerified:false,physicalExtractionVerified:false,certified:false});});
test.each(['binaryReviewHash','provenanceReviewHash','packageSha256','release','observedAt'])('D2 rejects altered observation %s',field=>{const x=setup();x.observation[field]='bad';expect(()=>review(x)).toThrow('COMPOSITE_D2_DISTRIBUTION_INVALID');});
test.each([['machine','I386'],['regularFile',false],['reparsePoint',true],['bytes',101],['sha256','bad'],['name','other.exe']])('D2 rejects signed extraction mismatch %s',(field,value)=>{const x=setup();x.observation.extractedFiles[0][field]=value;x.input.manifest.extractionEvidenceHash=digest(x.observation.extractedFiles);x.input.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.input.manifest)),x.privateKey).toString('base64');x.observation.provenanceReviewHash=reviewCompositeC5Provenance({...x.input,now}).reviewHash;expect(()=>review(x)).toThrow('COMPOSITE_D2_EXTRACTION_MISMATCH');});
test('D2 rejects unsigned extraction change',()=>{const x=setup();x.observation.extractedFiles[0].bytes++;expect(()=>review(x)).toThrow('COMPOSITE_D2_DISTRIBUTION_INVALID');});

const {reviewCompositeD2Security}=require('../studio/composite-pg-d2-security');
function securitySetup(changes={}){
 const x=setup();
 const policy={version:1,source:'https://www.postgresql.org/support/versioning/',securitySource:'https://www.postgresql.org/support/security/15/',reviewedAt:now-1,expiresAt:now+1000,supportEndsAt:now+2000,requiredRelease:'15.1',...changes};
 x.input.manifest.securityReviewHash=digest(policy);
 x.input.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.input.manifest)),x.privateKey).toString('base64');
 x.observation.provenanceReviewHash=reviewCompositeC5Provenance({...x.input,now}).reviewHash;
 return {...x,policy};
}
const securityReview=x=>reviewCompositeD2Security(x.input,x.observation,x.policy,now);
test('D2 signed current policy matches without physical certification',()=>{expect(securityReview(securitySetup())).toMatchObject({declaredPolicyMatched:true,patchLevelVerified:false,executable:false});});
test.each(['15.0','15.20'])('D2 blocks unapproved release against %s',requiredRelease=>{expect(securityReview(securitySetup({requiredRelease})).blockers).toContain('RELEASE_NOT_APPROVED');});
test.each([['source','https://example.com'],['securitySource','https://example.com'],['requiredRelease','16.1'],['expiresAt',now],['reviewedAt',now+1],['supportEndsAt',now],['expiresAt',now+604800001]])('D2 rejects invalid signed policy %s',(field,value)=>{expect(()=>securityReview(securitySetup({[field]:value}))).toThrow('COMPOSITE_D2_SECURITY_POLICY_INVALID');});
test('D2 rejects unsigned policy modification',()=>{const x=securitySetup();x.policy.requiredRelease='15.2';expect(()=>securityReview(x)).toThrow('COMPOSITE_D2_SECURITY_POLICY_INVALID');});

const {reviewCompositeD2Libraries}=require('../studio/composite-pg-d2-libraries');
function librarySetup(){
 const libraryReference=[{name:'libpq.dll',sha256:digest('libpq.dll'),bytes:200}];
 const publisherPins=['c'.repeat(64)];
 const x=securitySetup({libraryReference,publisherPins});
 const files=[...x.input.reference.binaries,...libraryReference].map(f=>({...f,machine:'AMD64',regularFile:true,reparsePoint:false,signatureStatus:'Valid',signerCertificateSha256:publisherPins[0]}));
 return {...x,libraries:{securityReviewHash:securityReview(x).reviewHash,observedAt:now,files}};
}
const libraryReview=x=>reviewCompositeD2Libraries(x.input,x.observation,x.policy,x.libraries,now);
test('D2 library inventory does not prove dependency closure',()=>{expect(libraryReview(librarySetup())).toMatchObject({declaredInventoryMatched:true,declaredPublisherMatched:true,dependencyClosureVerified:false,certified:false});});
test.each(['NotSigned','HashMismatch','UnknownError'])('D2 blocks signature status %s',status=>{const x=librarySetup();x.libraries.files[0].signatureStatus=status;expect(libraryReview(x).blockers).toContain('PUBLISHER_SIGNATURE_REVIEW_REQUIRED:postgres.exe');});
test('D2 blocks unpinned publisher',()=>{const x=librarySetup();x.libraries.files[0].signerCertificateSha256='d'.repeat(64);expect(libraryReview(x).declaredPublisherMatched).toBe(false);});
test.each(['missing','duplicate','unexpected'])('D2 rejects %s library coverage',mode=>{const x=librarySetup();if(mode==='missing'){x.libraries.files.pop();}else if(mode==='duplicate'){x.libraries.files.push({...x.libraries.files[0]});}else{x.libraries.files.push({...x.libraries.files[0],name:'unexpected.dll'});}expect(()=>libraryReview(x)).toThrow('COMPOSITE_D2_LIBRARY_MISMATCH');});
test.each([['machine','I386'],['sha256','bad'],['bytes',0],['reparsePoint',true],['regularFile',false]])('D2 rejects library mismatch %s',(field,value)=>{const x=librarySetup();x.libraries.files.at(-1)[field]=value;expect(()=>libraryReview(x)).toThrow('COMPOSITE_D2_LIBRARY_MISMATCH');});
test('D2 rejects unbound library observation',()=>{const x=librarySetup();x.libraries.securityReviewHash='bad';expect(()=>libraryReview(x)).toThrow('COMPOSITE_D2_LIBRARY_INVALID');});

const {reviewCompositeD2Readiness,executeCompositeD2}=require('../studio/composite-pg-d2-readiness');
function readinessSetup(){
 const x=librarySetup(),accountSid='S-1-5-21-1-2-3-1001';
 const bin=x.input.inventory.binDirectory;
 const entries=['C:\\','C:\\PostgreSQL','C:\\PostgreSQL\\15',bin,...x.libraries.files.map(f=>bin+'\\'+f.name)].map((path,i)=>({path,isDirectory:i<4,reparsePoint:false,accountSid,ownerSid:'S-1-5-18',grantedMask:0x120089}));
 return {...x,access:{libraryReviewHash:libraryReview(x).reviewHash,observedAt:now,accountSid,entries}};
}
const readinessReview=x=>reviewCompositeD2Readiness(x.input,x.observation,x.policy,x.libraries,x.access,now);
test('D2 readiness retains independent blockers even with declared matches',()=>{expect(readinessReview(readinessSetup())).toMatchObject({declaredReviewsMatched:true,effectiveAccessVerified:false,physicalCertification:false,executable:false});});
test.each([2,4,16,64,256,65536,262144,524288,0x40000000,0x10000000])('D2 detects mutation mask %s',mask=>{const x=readinessSetup();x.access.entries[0].grantedMask=mask;expect(readinessReview(x).declaredReviewsMatched).toBe(false);});
test('D2 detects runner ownership',()=>{const x=readinessSetup();x.access.entries[0].ownerSid=x.access.accountSid;expect(readinessReview(x).declaredReviewsMatched).toBe(false);});
test.each(['missing','duplicate','reparse','wrongType','wrongSid','wrongHash'])('D2 rejects unsafe access inventory %s',mode=>{const x=readinessSetup();if(mode==='missing'){x.access.entries.pop();}else if(mode==='duplicate'){x.access.entries[1]={...x.access.entries[0]};}else if(mode==='reparse'){x.access.entries[0].reparsePoint=true;}else if(mode==='wrongType'){x.access.entries[0].isDirectory=false;}else if(mode==='wrongSid'){x.access.entries[0].accountSid='S-1-5-18';}else{x.access.libraryReviewHash='bad';}expect(()=>readinessReview(x)).toThrow('COMPOSITE_D2_ACCESS_INVALID');});
test('D2 readiness preserves publisher blocker',()=>{const x=readinessSetup();x.libraries.files[0].signatureStatus='NotSigned';x.access.libraryReviewHash=libraryReview(x).reviewHash;expect(readinessReview(x).blockers).toContain('PUBLISHER_SIGNATURE_REVIEW_REQUIRED:postgres.exe');});
test('D2 physical execution disabled',()=>{expect(()=>executeCompositeD2()).toThrow('COMPOSITE_D2_PHYSICAL_EXECUTOR_DISABLED');});
