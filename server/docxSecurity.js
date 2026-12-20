
import {createRequire} from 'node:module';
import {crc32} from 'node:zlib';

const require=createRequire(import.meta.url);

const wordRequire=createRequire(
 require.resolve('word-extractor/package.json')
);

const mammothRequire=createRequire(
 require.resolve('mammoth/package.json')
);

const yauzl=wordRequire('yauzl');
const JSZip=mammothRequire('jszip');

const MAX_ARCHIVE_BYTES=8*1024*1024;
const MAX_EXPANDED_BYTES=32*1024*1024;
const MAX_ENTRY_BYTES=8*1024*1024;
const MAX_ENTRIES=1000;

export async function validateDocx(buffer){
 if(
  !Buffer.isBuffer(buffer)||
  !buffer.length||
  buffer.length>MAX_ARCHIVE_BYTES
 ){
  throw new Error('Invalid DOCX archive size.');
 }

 const archive=new JSZip();

 await new Promise((resolve,reject)=>{
  yauzl.fromBuffer(buffer,{
   lazyEntries:true,
   validateEntrySizes:true,
   strictFileNames:true,
   autoClose:true
  },(error,zip)=>{
   if(error){
    reject(new Error('Invalid DOCX archive.'));
    return;
   }

   let settled=false;
   let entries=0;
   let expandedBytes=0;

   const names=new Set();

   function abort(){
    if(settled)return;

    settled=true;
    zip.close();

    reject(new Error(
     'DOCX archive is invalid or exceeds safe limits.'
    ));
   }

   zip.on('error',abort);

   if(zip.entryCount>MAX_ENTRIES){
    abort();
    return;
   }

   zip.on('entry',entry=>{
    if(settled)return;

    entries++;

    const name=entry.fileName;
    const normalized=name.toLowerCase();

    if(
     entries>MAX_ENTRIES||
     !name||
     name.length>512||
     name.startsWith('/')||
     name.includes('\\')||
     name.includes(':')||
     /[\u0000-\u001f\u007f]/.test(name)||
     name.split('/').some(
      part=>part==='..'||part==='.'
     )||
     names.has(normalized)||
     (entry.generalPurposeBitFlag&1)!==0||
     ![0,8].includes(entry.compressionMethod)||
     entry.uncompressedSize>MAX_ENTRY_BYTES||
     expandedBytes+entry.uncompressedSize>
      MAX_EXPANDED_BYTES
    ){
     abort();
     return;
    }

    names.add(normalized);

    const isDirectory=name.endsWith('/');

if(isDirectory&&entry.uncompressedSize!==0){
 abort();
 return;
}

    zip.openReadStream(entry,(error,stream)=>{
     if(error){
      abort();
      return;
     }

     if(settled){
      stream.destroy();
      return;
     }

     let entryBytes=0;
     let checksum=0;
     const chunks=[];

     stream.on('error',abort);

     stream.on('data',chunk=>{
      if(settled)return;

      entryBytes+=chunk.length;
      expandedBytes+=chunk.length;
      checksum=crc32(chunk,checksum);

      if(
       entryBytes>MAX_ENTRY_BYTES||
       expandedBytes>MAX_EXPANDED_BYTES
      ){
       stream.destroy();
       abort();
       return;
      }

      chunks.push(chunk);
     });

     stream.on('end',()=>{
      if(settled)return;

      if(
 entryBytes!==entry.uncompressedSize||
 (checksum>>>0)!==(entry.crc32>>>0)
){
 abort();
 return;
}

      try{
       if(!isDirectory){
 archive.file(
  name,
  Buffer.concat(chunks,entryBytes),
  {createFolders:false}
 );
}

       zip.readEntry();
      }catch{
       abort();
      }
     });
    });
   });

   zip.once('end',()=>{
    if(settled)return;

    if(
     !archive.file('[Content_Types].xml')||
     !archive.file('word/document.xml')
    ){
     abort();
     return;
    }

    settled=true;
    resolve();
   });

   zip.readEntry();
  });
 });

 return archive.generateAsync({
  type:'nodebuffer',
  compression:'STORE'
 });
}
