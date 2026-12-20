
import {createRequire} from 'node:module';
import {TextDecoder} from 'node:util';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import {validateDocx} from './docxSecurity.js';

const require=createRequire(import.meta.url);
const parsePDF=require('pdf-parse/lib/pdf-parse.js');

const MAX_FILE_BYTES=8*1024*1024;
const MAX_TEXT_LENGTH=500000;
const MAX_BASE64_LENGTH=4*Math.ceil(MAX_FILE_BYTES/3);

async function extract(doc){
 if(
  !doc||
  typeof doc.content!=='string'||
  doc.content.length>MAX_BASE64_LENGTH
 ){
  throw new Error('Invalid document input.');
 }

 const buffer=Buffer.from(doc.content,'base64');

 if(!buffer.length||buffer.length>MAX_FILE_BYTES){
  throw new Error('Invalid document size.');
 }

 switch(doc.extension){
  case '.pdf':{
   const result=await parsePDF(buffer,{max:200});

   if(result.numpages>200){
    throw new Error('PDF page limit exceeded.');
   }

   return result.text;
  }

  case '.docx':{
 const validatedBuffer=await validateDocx(buffer);

 return (
  await mammoth.extractRawText({
   buffer:validatedBuffer
  })
 ).value;
}

  case '.doc':
   return (await new WordExtractor().extract(buffer)).getBody();

  case '.txt':
   return new TextDecoder('utf-8',{
    fatal:true
   }).decode(buffer);

  default:
   throw new Error('Unsupported document type.');
 }
}

process.once('message',async message=>{
 try{
  if(message?.action!=='extract'){
   throw new Error('Unsupported parser action.');
  }

  const text=await extract(message.doc);

  if(
   typeof text!=='string'||
   text.length>MAX_TEXT_LENGTH
  ){
   throw new Error('Extracted text exceeds safe limits.');
  }

  process.send?.({
   ok:true,
   text
  });
} catch (err) {
 process.send?.({
  ok: false,
  error: err?.message || String(err)
 });
}
});
