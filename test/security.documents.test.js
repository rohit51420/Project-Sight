
import {EventEmitter} from 'node:events';
import {limitUploads} from '../server/documents.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {document,extract} from '../server/documents.js';
import {validateDocx} from '../server/docxSecurity.js';

const require=createRequire(import.meta.url);

const mammothRequire=createRequire(
 require.resolve('mammoth/package.json')
);

const JSZip=mammothRequire('jszip');

async function fixture(extra={}){
 const zip=new JSZip();

 zip.file(
  '[Content_Types].xml',
  '<?xml version="1.0"?>'+
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
  '<Default Extension="xml" ContentType="application/xml"/>'+
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'+
  '</Types>'
 );

 zip.file(
  'word/document.xml',
  '<?xml version="1.0"?>'+
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
  '<w:body><w:p><w:r><w:t>'+
  'Synthetic tender document'+
  '</w:t></w:r></w:p></w:body>'+
  '</w:document>'
 );

 for(const [name,content] of Object.entries(extra)){
  zip.file(name,content);
 }

 return zip.generateAsync({
  type:'nodebuffer',
  compression:'DEFLATE'
 });
}

test('SEC-DOC-001 strict UTF-8 validation',()=>{
 assert.throws(
  ()=>document({
   originalname:'invalid.txt',
   buffer:Buffer.from([0xc3,0x28])
  }),
  error=>error.status===415
 );

 const valid=document({
  originalname:'valid.txt',
  buffer:Buffer.from('Valid text \u20b9')
 });

 assert.equal(valid.extension,'.txt');
});

test('SEC-DOC-002 invalid DOCX archive is rejected',async()=>{
 await assert.rejects(
  validateDocx(Buffer.from('Not a ZIP archive'))
 );
});

test('SEC-DOC-003 valid DOCX passes validation and extraction',async()=>{
 const buffer=await fixture();

 const validated=await validateDocx(buffer);

 assert.ok(Buffer.isBuffer(validated));

 const doc=document({
  originalname:'fixture.docx',
  buffer
 });

 const text=await extract(doc);

 assert.match(text,/Synthetic tender document/);
});

test('SEC-DOC-004 oversized expanded entry is rejected',async()=>{
 const buffer=await fixture({
  'word/oversized.xml':Buffer.alloc(
   8*1024*1024+1,65
  )
 });

 await assert.rejects(
  validateDocx(buffer),
  /safe limits/
 );
});

test('SEC-DOC-005 archive entry count is bounded',async()=>{
 const zip=new JSZip();

 for(let i=0;i<1001;i++){
  zip.file('entry-'+i+'.txt','test');
 }

 const buffer=await zip.generateAsync({
  type:'nodebuffer'
 });

 await assert.rejects(
  validateDocx(buffer),
  /safe limits/
 );
});

test('SEC-DOC-006 parser concurrency is bounded and capacity recovers',async()=>{
 const doc=document({
  originalname:'fixture.txt',
  buffer:Buffer.from('Synthetic tender text')
 });

 const results=await Promise.allSettled([
  extract(doc),
  extract(doc),
  extract(doc)
 ]);

 assert.equal(results[0].status,'fulfilled');
 assert.equal(results[1].status,'fulfilled');
 assert.equal(results[2].status,'rejected');

 assert.equal(results[2].reason.status,503);

 assert.equal(
  await extract(doc),
  'Synthetic tender text'
 );
});

test('SEC-DOC-007 extracted text limit is enforced',async()=>{
 const doc=document({
  originalname:'large.txt',
  buffer:Buffer.alloc(500001,65)
 });

 await assert.rejects(
  extract(doc),
  error=>error.status===422
 );
});

test('SEC-DOC-008 malformed parser input fails safely',async()=>{
 const doc={
  extension:'.docx',
  content:Buffer.from('Invalid archive').toString('base64')
 };

 await assert.rejects(
  extract(doc),
  error=>error.status===422
 );

 const valid=document({
  originalname:'recovery.txt',
  buffer:Buffer.from('Parser recovered')
 });

 assert.equal(await extract(valid),'Parser recovered');
});


test('SEC-DOC-009 upload concurrency is bounded and capacity recovers',()=>{
 function response(){
  const res=new EventEmitter();

  res.status=function(code){
   this.statusCode=code;
   return this;
  };

  res.json=function(body){
   this.body=body;
   return this;
  };

  return res;
 }

 const first=response();
 const second=response();
 const third=response();
 const fourth=response();

 let admitted=0;
 const next=()=>admitted++;

 try{
  limitUploads({},first,next);
  limitUploads({},second,next);
  limitUploads({},third,next);

  assert.equal(admitted,2);
  assert.equal(third.statusCode,503);
  assert.equal(third.body.success,false);

  first.emit('finish');
  first.emit('close');

  limitUploads({},fourth,next);

  assert.equal(admitted,3);

  const fifth=response();

  limitUploads({},fifth,next);

  assert.equal(fifth.statusCode,503);
  assert.equal(admitted,3);
 }finally{
  first.emit('close');
  second.emit('close');
  fourth.emit('close');
 }

 const recovered=response();

 try{
  limitUploads({},recovered,next);
  assert.equal(admitted,4);
 }finally{
  recovered.emit('finish');
 }
});


test('SEC-DOC-010 corrupted archive checksum is rejected',async()=>{
 const buffer=Buffer.from(await fixture());

 // Locate the first ZIP central directory entry.
 const signature=Buffer.from([0x50,0x4b,0x01,0x02]);
 const offset=buffer.indexOf(signature);

 assert.ok(offset>=0);

 // Corrupt the recorded CRC32 checksum.
 const original=buffer.readUInt32LE(offset+16);

 buffer.writeUInt32LE(
  (original^0xffffffff)>>>0,
  offset+16
 );

 await assert.rejects(
  validateDocx(buffer),
  /safe limits/
 );
});

test('SEC-DOC-011 cumulative archive expansion is bounded',async()=>{
 const extra={};

 for(let i=0;i<5;i++){
  extra['word/expanded-'+i+'.xml']=
   Buffer.alloc(7*1024*1024,65);
 }

 const buffer=await fixture(extra);

 assert.ok(buffer.length<8*1024*1024);

 await assert.rejects(
  validateDocx(buffer),
  /safe limits/
 );
});

test('SEC-DOC-012 case-insensitive duplicate archive paths are rejected',async()=>{
 const buffer=await fixture({
  'word/duplicate.xml':'First synthetic entry',
  'word/DUPLICATE.xml':'Second synthetic entry'
 });

 await assert.rejects(
  validateDocx(buffer),
  /safe limits/
 );
});

test('SEC-DOC-013 corrupted directory checksum is rejected',async()=>{
 const buffer=Buffer.from(await fixture());

 const signature=Buffer.from([0x50,0x4b,0x01,0x02]);

 let offset=buffer.indexOf(signature);
 let corrupted=false;

 while(offset>=0&&offset+46<=buffer.length){
  const nameLength=buffer.readUInt16LE(offset+28);
  const extraLength=buffer.readUInt16LE(offset+30);
  const commentLength=buffer.readUInt16LE(offset+32);

  const name=buffer.subarray(
   offset+46,
   offset+46+nameLength
  ).toString('utf8');

  if(name.endsWith('/')){
   buffer.writeUInt32LE(1,offset+16);
   corrupted=true;
   break;
  }

  offset+=46+nameLength+extraLength+commentLength;

  if(!buffer.subarray(offset,offset+4).equals(signature)){
   break;
  }
 }

 assert.ok(corrupted,'Fixture must contain a directory entry');

 await assert.rejects(
  validateDocx(buffer),
  /safe limits/
 );
});